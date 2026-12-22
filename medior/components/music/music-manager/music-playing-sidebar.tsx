import { Comp, FileBase, PlayerQueue, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, makeClasses } from "medior/utils/client";
import { Fmt, getMusicTrackTitle } from "medior/utils/common";

export const MusicPlayingSidebar = Comp(() => {
  const stores = useStores();
  const store = stores.music.player;

  const { css } = useClasses(null);

  const file = store.file;
  if (!file) return null;

  const title = getMusicTrackTitle(file);
  const album = [file.music?.album, file.music?.year].filter(Boolean).join(" · ");
  const format = [
    file.ext?.toUpperCase(),
    file.bitrate ? `${Fmt.bytes(file.bitrate)}/s` : null,
    Fmt.duration(file.duration),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <View
      column
      flex="none"
      width="20rem"
      minHeight={0}
      bgColor={store.coverTheme?.queue ?? colors.foreground}
    >
      <Text preset="detail-label" padding={{ all: "0.5rem 0.75rem 0.25rem" }}>
        {"Playing Tracks"}
      </Text>

      <View row flex={1} minHeight={0}>
        <PlayerQueue />
      </View>

      <View column flex="none" spacing="0.2rem" padding={{ all: "0.5rem 0.75rem" }}>
        <Text preset="detail-label">{"Track Information"}</Text>

        <Text fontWeight={600} tooltip={title}>
          {title}
        </Text>

        {file.music?.artist && (
          <Text color={colors.custom.lightGrey} fontSize="0.85em">
            {file.music.artist}
          </Text>
        )}

        {album && (
          <Text color={colors.custom.lightGrey} fontSize="0.85em">
            {album}
          </Text>
        )}

        {file.music?.genre && (
          <Text color={colors.custom.lightGrey} fontSize="0.85em">
            {file.music.genre}
          </Text>
        )}

        <Text color={colors.custom.lightGrey} fontSize="0.8em">
          {format}
        </Text>
      </View>

      <View flex="none" overflow="hidden" className={css.cover}>
        {store.coverUrl ? (
          <View
            component="img"
            src={store.coverUrl}
            alt={title}
            draggable={false}
            className={css.coverImage}
          />
        ) : (
          <FileBase.Image
            thumb={file.thumb}
            fileId={file.id}
            isCorrupted={file.isCorrupted}
            title={title}
            fit="cover"
          />
        )}
      </View>
    </View>
  );
});

const useClasses = makeClasses({
  cover: {
    aspectRatio: "1",
    width: "100%",
  },
  coverImage: {
    width: "100%",
    height: "100%",
    objectFit: "cover",
  },
});
