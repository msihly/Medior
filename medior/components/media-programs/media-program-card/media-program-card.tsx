import {
  Comp,
  FileBase,
  Icon,
  MediaProgramContinueBar,
  View,
  WatchStatusChip,
} from "medior/components";
import { makeTileClickHandler } from "medior/components/files/hooks";
import { MediaProgram, MediaProgramSearch, useStores } from "medior/store";
import { colors, CSS, toast } from "medior/utils/client";
import { getMediaProgramDetails } from "medior/utils/common";
import { MediaProgramContextMenu } from "./media-program-context-menu";

export const POSTER_FOOTER_BACKGROUND = `linear-gradient(to bottom, transparent, rgba(0, 0, 0, 0.25) 1rem, rgba(0, 0, 0, 0.6) 2rem, rgba(0, 0, 0, 0.85) 3rem, ${colors.foreground})`;

export interface MediaProgramCardProps {
  height?: CSS["height"];
  landscape?: boolean;
  program: MediaProgram;
  rank?: { index: number; isChanged: boolean };
  search?: MediaProgramSearch;
}

export const MediaProgramCard = Comp(
  ({ height = "24rem", landscape, program, rank, search }: MediaProgramCardProps) => {
    const stores = useStores();
    const store = stores.mediaProgram;

    const programSearch = search ?? store.manager.search;
    const artPath = landscape
      ? (program.meta?.bannerPath ?? program.meta?.posterPath)
      : program.meta?.posterPath;
    const poster = programSearch.files.get(program.posterFileId);
    const continuePoint = programSearch.getContinuePoint(program);
    const hasGenres = program.genres.length > 0;

    const handleClick = makeTileClickHandler({
      id: program.id,
      select: programSearch.handleSelect,
    });

    const handleOpen = async () => {
      store.editor.setIsOpen(true);

      const res = await store.editor.loadProgram(program.id);
      if (!res.success) toast.error(res.error);
    };

    return (
      <MediaProgramContextMenu program={program} search={programSearch} onOpen={handleOpen}>
        <FileBase.Container
          height={height}
          onClick={handleClick}
          onDoubleClick={handleOpen}
          selected={programSearch.getIsSelected(program.id)}
        >
          {artPath ? (
            <FileBase.Image thumb={{ path: artPath }} title={program.name} fit="cover" />
          ) : poster ? (
            <FileBase.Image
              thumb={poster.thumb}
              fileId={poster.id}
              isCorrupted={poster.isCorrupted}
              title={program.name}
              fit="cover"
            />
          ) : (
            <View column flex={1} align="center" justify="center">
              <Icon name="LiveTv" size="3rem" color={colors.custom.grey} />
            </View>
          )}

          <FileBase.RatingChip position="top-left" rating={program.rating} size="small" />

          <WatchStatusChip
            position="top-right"
            size="small"
            isRewatching={program.isRewatching}
            total={program.episodeCounts.total}
            watched={program.episodeCounts.watched}
            watchStatus={program.watchStatus}
          />

          {rank && (
            <FileBase.Chip
              position="bottom-left"
              size="small"
              footerOffset={hasGenres ? "4.6rem" : "2.6rem"}
              label={`#${rank.index + 1}`}
              bgColor={rank.isChanged ? colors.custom.purple : undefined}
              color={colors.custom.white}
            />
          )}

          <FileBase.Footer
            height={hasGenres ? "7.25rem" : "5.5rem"}
            background={POSTER_FOOTER_BACKGROUND}
          >
            <View column width="100%" overflow="hidden">
              <FileBase.FooterText text={program.name} textProps={{ fontWeight: 600 }} />

              <FileBase.FooterText
                text={getMediaProgramDetails(program)}
                textProps={{ color: colors.custom.lightGrey, fontSize: "0.75em" }}
              />

              {hasGenres && <FileBase.Tags compact tags={program.genres} />}
            </View>
          </FileBase.Footer>

          {continuePoint && <MediaProgramContinueBar continuePoint={continuePoint} />}
        </FileBase.Container>
      </MediaProgramContextMenu>
    );
  },
);
