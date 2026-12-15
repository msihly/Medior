import {
  Comp,
  ContextMenu,
  EPISODE_DISCUSSION_MENU_ITEM,
  EPISODE_TITLE_TRANSLATION_MENU_ITEM,
  FileBase,
  Icon,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, makeClasses, toast } from "medior/utils/client";
import { formatMediaProgramDate, MediaProgramEpisodeMeta } from "medior/utils/common";
import { MediaProgramMissingChip } from "./media-program-missing-chip";

export interface MediaProgramMissingEpisodeProps {
  episode: MediaProgramEpisodeMeta;
}

export const MediaProgramMissingEpisode = Comp(({ episode }: MediaProgramMissingEpisodeProps) => {
  const stores = useStores();
  const store = stores.mediaProgram.editor;

  const { css } = useClasses(null);

  const mark = store.getMissingMark(episode.number);
  const title = store.getEpisodeTitle(episode.title) ?? `Episode ${episode.number}`;
  const subtitle = formatMediaProgramDate(episode.airDate);

  const handleClick = (event: React.MouseEvent) =>
    store.selectMissingEpisode({
      hasCtrl: event.ctrlKey,
      hasShift: event.shiftKey,
      number: episode.number,
    });

  const handleDiscussion = async () => {
    const res = await store.openEpisodeDiscussion({ episodeNumber: episode.number });
    if (!res.success) toast.error(res.error);
  };

  const handleTitleTranslation = () =>
    stores.mediaProgram.titleTranslation.open({
      programId: store.program.id,
      titles: store.getTitlesToTranslate({ number: episode.number }),
    });

  return (
    <ContextMenu
      id={`missing-episode-${episode.number}`}
      menuItems={[
        episode.title
          ? { ...EPISODE_TITLE_TRANSLATION_MENU_ITEM, onClick: handleTitleTranslation }
          : null,
        { ...EPISODE_DISCUSSION_MENU_ITEM, onClick: handleDiscussion },
      ]}
    >
      <FileBase.Container
        height="auto"
        onClick={handleClick}
        selected={store.selectedMissingNumbers.includes(episode.number)}
      >
        <View position="relative" overflow="hidden" className={css.thumb}>
          {episode.stillPath ? (
            <FileBase.Image thumb={{ path: episode.stillPath }} title={title} fit="cover" />
          ) : (
            <View column height="100%" align="center" justify="center">
              <Icon name="VideocamOff" size="2.5rem" color={colors.custom.grey} />
            </View>
          )}

          <FileBase.Chip
            position="top-right"
            size="small"
            label={store.getEpisodeLabel(episode.number)}
            icon={mark === "watched" ? "CheckCircle" : undefined}
            iconColor={colors.custom.green}
            color={colors.custom.white}
          />

          <MediaProgramMissingChip
            mark={mark}
            position="bottom-left"
            size="small"
            footerOffset={subtitle ? "2.6rem" : "1.5rem"}
          />

          <FileBase.Footer height={subtitle ? "3rem" : "1.8rem"}>
            <View column width="100%" overflow="hidden">
              <FileBase.FooterText text={title} noTooltip textProps={{ fontWeight: 600 }} />

              <FileBase.FooterText
                text={subtitle}
                noTooltip
                textProps={{ color: colors.custom.lightGrey, fontSize: "0.75em" }}
              />
            </View>
          </FileBase.Footer>
        </View>
      </FileBase.Container>
    </ContextMenu>
  );
});

const useClasses = makeClasses({
  thumb: {
    aspectRatio: "16 / 9",
    borderRadius: "inherit",
  },
});
