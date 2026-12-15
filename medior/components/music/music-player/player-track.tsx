import { Chip, Comp, FileBase, MEDIA_PROGRAM_RADIUS, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { Fmt, getMusicTrackTitle } from "medior/utils/common";

export const PlayerTrack = Comp(() => {
  const stores = useStores();
  const store = stores.music.player;

  const file = store.file;
  const title = getMusicTrackTitle(file);

  return (
    <View row flex={1} align="center" minWidth={0} maxWidth="22rem" spacing="0.75rem">
      <View
        flex="none"
        width="3rem"
        height="3rem"
        overflow="hidden"
        borderRadiuses={{ all: MEDIA_PROGRAM_RADIUS }}
      >
        <FileBase.Image
          thumb={file.thumb}
          fileId={file.id}
          isCorrupted={file.isCorrupted}
          title={title}
          fit="cover"
        />
      </View>

      <View column flex={1} minWidth={0}>
        <Text fontWeight={600} tooltip={title}>
          {title}
        </Text>

        {file.music?.artist && (
          <Text color={colors.custom.lightGrey} fontSize="0.8em">
            {file.music.artist}
          </Text>
        )}
      </View>

      <Chip
        label={Fmt.commas(store.index + 1)}
        denominator={Fmt.commas(store.fileIds.length)}
        bgColor={store.coverTheme?.accent}
      />
    </View>
  );
});
