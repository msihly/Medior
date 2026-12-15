import Color from "color";
import {
  Comp,
  FileBase,
  IconButton,
  MEDIA_PROGRAM_BORDER,
  RatingButton,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, makeClasses, toast } from "medior/utils/client";
import { getMusicTrackTitle } from "medior/utils/common";
import { PlayerControls } from "./player-controls";
import { PlayerModes } from "./player-modes";
import { PlayerQueue } from "./player-queue";
import { PlayerSeek } from "./player-seek";
import { COMPACT_ICON_SIZE } from "./player-size";
import { PlayerVolumeMenu } from "./player-volume-menu";
import { usePlayerCover } from "./use-player-cover";

const COMPACT_CONTROLS_HEIGHT = "2.4rem";

const FADE_STEPS = [0, 0.02, 0.08, 0.18, 0.32, 0.5, 0.68, 0.84, 0.95, 1];

const getFadeGradient = (color: string) =>
  `linear-gradient(to bottom, ${FADE_STEPS.map(
    (alpha, index) =>
      `${Color(color).alpha(alpha).string()} ${(index / (FADE_STEPS.length - 1)) * 100}%`,
  ).join(", ")})`;

export const MusicCompactPlayer = Comp(() => {
  const stores = useStores();
  const store = stores.music.player;

  const { css } = useClasses(null);

  usePlayerCover(true);

  const file = store.file;
  const title = getMusicTrackTitle(file);
  const barColor = store.coverTheme?.bar ?? colors.foreground;

  const handleRate = async (rating: number) => {
    const res = await store.rate(rating);
    if (!res.success) toast.error(res.error);
  };

  return (
    <View column flex={1} minHeight={0}>
      <View row flex={1} minHeight={0}>
        <View position="relative" flex="none" overflow="hidden" className={css.cover}>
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

          <FileBase.Footer height="8rem" background={getFadeGradient(barColor)}>
            <View column width="100%" overflow="hidden">
              <FileBase.FooterText text={title} textProps={{ fontWeight: 600 }} />

              <FileBase.FooterText
                text={file.music?.artist}
                textProps={{ color: colors.custom.lightGrey, fontSize: "0.75em" }}
              />
            </View>
          </FileBase.Footer>
        </View>

        <PlayerQueue />
      </View>

      <View
        row
        flex="none"
        align="center"
        spacing="0.5rem"
        height={COMPACT_CONTROLS_HEIGHT}
        padding={{ all: "0 0.5rem" }}
        bgColor={barColor}
        borders={{ top: MEDIA_PROGRAM_BORDER }}
      >
        <PlayerControls isCompact />

        <PlayerVolumeMenu />

        <PlayerSeek isCompact />

        <RatingButton rating={file.rating} setRating={handleRate} />

        <PlayerModes isCompact />

        <IconButton
          name="CloseFullscreen"
          tooltip="Dock"
          onClick={store.dock}
          color={colors.custom.lightGrey}
          size="small"
          iconProps={{ size: COMPACT_ICON_SIZE }}
        />
      </View>
    </View>
  );
});

const useClasses = makeClasses({
  cover: {
    aspectRatio: "1",
    height: "100%",
    maxWidth: "70vw",
  },
  coverImage: {
    width: "100%",
    height: "100%",
    objectFit: "cover",
  },
});
