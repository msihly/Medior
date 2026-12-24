import {
  Button,
  Chip,
  Comp,
  FileBase,
  getBookStatusMeta,
  Icon,
  IconName,
  MEDIA_PROGRAM_BUTTON_PROPS,
  MEDIA_PROGRAM_RADIUS,
  MediaProgramInlineInput,
  Text,
  View,
} from "medior/components";
import { OptionButton } from "medior/components/media-programs/media-program-hero/option-button";
import { BookPageKind, useStores } from "medior/store";
import { colors, makeClasses, toast } from "medior/utils/client";
import {
  BOOK_STATUSES,
  BookSeriesInfo,
  BookStatus,
  formatBookSeries,
  getCountLabel,
  parseBookSeries,
} from "medior/utils/common";

const KINDS: Record<BookPageKind, { icon: IconName; label: string }> = {
  author: { icon: "Person", label: "Author" },
  book: { icon: "MenuBook", label: "Book" },
  series: { icon: "CollectionsBookmark", label: "Series" },
};

export const BookHero = Comp(() => {
  const stores = useStores();
  const store = stores.book.editor;

  const { css } = useClasses(null);

  const { book, cover, group } = store;
  const kind = KINDS[store.kind] ?? KINDS.book;
  const name = (book ?? group)?.name;
  const percent = Math.round(book?.progress ?? 0);
  const series = formatBookSeries(book?.series);
  const status = book && getBookStatusMeta(book.status);

  const handleAuthors = (authors: string) => handleSave({ authors });

  const handleName = (name: string) => handleSave({ name });

  const handleSave = async (details: {
    authors?: string;
    name?: string;
    series?: BookSeriesInfo | null;
  }) => {
    const res = await stores.book.saveDetails({ ...details, id: book.id });
    if (!res.success) toast.error(res.error);
  };

  const handleSeries = (value: string) => handleSave({ series: parseBookSeries(value) });

  const handleStatus = async (status: BookStatus) => {
    const res = await stores.book.setStatus({ ids: [book.id], status });
    if (!res.success) toast.error(res.error);
  };

  return (
    <View
      row
      align="flex-end"
      spacing="1.25rem"
      padding={{ all: "1.25rem 1.5rem 1rem" }}
      bgColor={colors.background}
    >
      <View
        column
        flex="none"
        width="10rem"
        height="15rem"
        overflow="hidden"
        bgColor={colors.foregroundCard}
        borderRadiuses={{ all: MEDIA_PROGRAM_RADIUS }}
        className={css.cover}
      >
        {cover ? (
          <FileBase.Image
            thumb={cover.thumb}
            fileId={cover.id}
            isCorrupted={cover.isCorrupted}
            title={name}
            fit="cover"
          />
        ) : (
          <View column flex={1} align="center" justify="center">
            <Icon name={kind.icon} size="3rem" color={colors.custom.grey} />
          </View>
        )}
      </View>

      {name && (
        <View column flex={1} minWidth={0} spacing="0.5rem">
          <View column align="flex-start">
            <Text color={colors.custom.lightGrey} fontSize="0.85em" fontWeight={600}>
              {kind.label}
            </Text>

            {book ? (
              <MediaProgramInlineInput
                value={name}
                onSave={handleName}
                fontSize="2em"
                fontWeight={700}
                height="auto"
              >
                <Text fontSize="2em" fontWeight={700} whiteSpace="normal" lineHeight={1.15}>
                  {name}
                </Text>
              </MediaProgramInlineInput>
            ) : (
              <Text fontSize="2em" fontWeight={700} whiteSpace="normal" lineHeight={1.15}>
                {name}
              </Text>
            )}
          </View>

          {book && (
            <View row wrap="wrap" align="center" className={css.pills}>
              <MediaProgramInlineInput
                value={book.authorNames}
                onSave={handleAuthors}
                width="20rem"
              >
                <Button
                  {...MEDIA_PROGRAM_BUTTON_PROPS}
                  text={book.authorName || "Add Author"}
                  icon="Person"
                  textColor={book.authorName ? undefined : colors.custom.lightGrey}
                />
              </MediaProgramInlineInput>

              <MediaProgramInlineInput value={series} onSave={handleSeries} width="20rem">
                <Button
                  {...MEDIA_PROGRAM_BUTTON_PROPS}
                  text={series || "Add Series"}
                  icon="CollectionsBookmark"
                  textColor={series ? undefined : colors.custom.lightGrey}
                />
              </MediaProgramInlineInput>

              <OptionButton
                options={BOOK_STATUSES}
                value={book.status}
                setValue={handleStatus}
                label={
                  book.status === "reading" && percent > 0
                    ? `${status.label} ${percent}%`
                    : status.label
                }
                color={status.bgColor}
                textColor={colors.custom.white}
              />
            </View>
          )}

          {group && (
            <View row wrap="wrap" align="center" className={css.pills}>
              <Chip label={getCountLabel(group.bookCount, "Book")} />

              {group.finishedCount > 0 && <Chip label={`${group.finishedCount} Finished`} />}
            </View>
          )}
        </View>
      )}
    </View>
  );
});

const useClasses = makeClasses({
  cover: {
    boxShadow: "0 0.5rem 1.5rem rgba(0, 0, 0, 0.6)",
  },
  pills: {
    gap: "0.35rem",
  },
});
