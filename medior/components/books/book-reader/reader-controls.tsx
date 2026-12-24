import { Comp, IconButton, IconName, MenuButton } from "medior/components";
import { File, useStores } from "medior/store";
import { colors, makeClasses, toast } from "medior/utils/client";
import { BookPanel, getBookKind } from "medior/utils/common";
import { AppearanceFields } from "./appearance-fields";

const NO_TEXT_LABEL = "No text in this PDF";

const PANELS: { icon: IconName; label: string; needsText?: boolean; value: BookPanel }[] = [
  { icon: "Toc", label: "Contents", value: "contents" },
  { icon: "Search", label: "Search", needsText: true, value: "search" },
  { icon: "BorderColor", label: "Highlights", value: "highlights" },
];

export interface BookReaderControlsProps {
  file: File;
}

export const BookReaderControls = Comp(({ file }: BookReaderControlsProps) => {
  const stores = useStores();
  const store = stores.book.reader;

  const { css } = useClasses(null);

  const hasText = file.book?.hasText !== false;
  const isBookmarked = !!store.viewBookmark;
  const isPages = store.layout === "pages";

  const handleBookmark = async () => {
    const res = await store.toggleBookmark();
    if (!res.success) toast.error(res.error);
  };

  return (
    <>
      {PANELS.map(({ icon, label, needsText, value }) => {
        const isDisabled = needsText && !hasText;

        return (
          <IconButton
            key={value}
            name={icon}
            onClick={() => store.togglePanel(value)}
            tooltip={isDisabled ? NO_TEXT_LABEL : label}
            disabled={isDisabled}
            className={store.panel === value ? css.active : undefined}
          />
        );
      })}

      <IconButton
        name={isBookmarked ? "Bookmark" : "BookmarkBorder"}
        onClick={handleBookmark}
        tooltip={isBookmarked ? "Remove Bookmark" : "Add Bookmark"}
        disabled={!store.view}
      />

      {getBookKind(file.ext) === "epub" && (
        <MenuButton
          icon="TextFields"
          tooltip="Text Appearance"
          keepMounted={false}
          menuWidth="18rem"
        >
          <AppearanceFields />
        </MenuButton>
      )}

      <IconButton
        name={isPages ? "ViewStream" : "AutoStories"}
        onClick={store.toggleLayout}
        tooltip={isPages ? "Scroll" : "Pages"}
      />
    </>
  );
});

const useClasses = makeClasses({
  active: {
    backgroundColor: colors.control,
  },
});
