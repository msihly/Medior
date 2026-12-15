import { shell } from "@electron/remote";
import { useState } from "react";
import {
  Button,
  Chip,
  Comp,
  IconButton,
  ListItem,
  MEDIA_PROGRAM_BUTTON_PROPS,
  MediaProgramGenresModal,
  MediaProgramSection,
  MenuButton,
  sortTags,
  TagChip,
  Text,
  View,
} from "medior/components";
import { formatDate } from "medior/components/drawer/activity-meta";
import { tagToOption, useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import {
  Fmt,
  formatMediaProgramDate,
  getCountLabel,
  MEDIA_PROGRAM_META_SOURCES,
} from "medior/utils/common";
import { AboutRow } from "./about-row";
import { MediaProgramAboutRows } from "./media-program-about-rows";
import { MediaProgramPillGroup } from "./media-program-pill-group";
import { ProgramTagInput } from "./program-tag-input";

export const MediaProgramAbout = Comp(() => {
  const stores = useStores();
  const store = stores.mediaProgram.editor;

  const [isGenresOpen, setIsGenresOpen] = useState(false);

  const program = store.program;
  const canRewatch = program?.isRewatching || program?.watchStatus === "watched";
  const meta = store.shownMeta;
  const genres = program ? sortTags(program.genres, stores.tag.getCategory) : [];
  const genreLabels = new Set(genres.map(({ label }) => label.toLowerCase()));
  const sourceGenres = (meta?.genres ?? []).filter(
    (genre) => !genreLabels.has(genre.toLowerCase()),
  );
  const sourceLabel = MEDIA_PROGRAM_META_SOURCES.find(({ value }) => value === meta?.source)?.label;
  const startDate = formatMediaProgramDate(meta?.startDate);
  const endDate = formatMediaProgramDate(meta?.endDate);
  const fileCount = Fmt.commas(program?.fileCount ?? 0);
  const rows: { label: string; value: string }[] = [
    {
      label: meta?.source === "anilist" || meta?.isMovie ? "Studio" : "Network",
      value: meta?.network,
    },
    { label: "Format", value: meta?.format },
    { label: "Status", value: meta?.status },
    { label: "Aired", value: startDate ? `${startDate} – ${endDate ?? "Present"}` : null },
    { label: "Score", value: meta?.score ? `${meta.score}%` : null },
    {
      label: "Episodes",
      value: meta?.episodeCount ? `${fileCount} of ${Fmt.commas(meta.episodeCount)}` : fileCount,
    },
    { label: "Size", value: Fmt.bytes(program?.size ?? 0) },
    {
      label: "Watched",
      value: `${Fmt.commas(program?.episodeCounts.watched ?? 0)} of ${Fmt.commas(program?.episodeCounts.total ?? 0)}`,
    },
    {
      label: "Rewatched",
      value: program?.rewatchCount > 0 ? getCountLabel(program.rewatchCount, "time") : null,
    },
    {
      label: "Last Watched",
      value: program?.dateLastWatched ? formatDate(program.dateLastWatched) : null,
    },
  ].filter(({ value }) => value);

  const handleDelete = (onClose: () => void) => {
    onClose();
    stores.mediaProgram.setIdsForConfirmDelete([program.id]);
    stores.mediaProgram.setIsConfirmDeleteOpen(true);
  };

  const handleGenresClose = () => setIsGenresOpen(false);

  const handleGenresOpen = () => {
    store.setGenres(program.genres.map(tagToOption));
    setIsGenresOpen(true);
  };

  const handleMetaModalOpen = (onClose: () => void) => {
    onClose();
    stores.mediaProgram.setMetaMatchProgramId(program.id);
  };

  const handleOpenSource = async () => {
    try {
      await shell.openExternal(meta.url);
    } catch (error) {
      toast.error(error.message);
    }
  };

  const handleRefreshMeta = async (onClose: () => void) => {
    onClose();

    const res = await stores.mediaProgram.regenMediaProgramMeta([program.id]);
    if (!res.success) toast.error(res.error);
  };

  const handleRewatch = async (onClose: () => void) => {
    onClose();

    const res = await stores.mediaProgram.updateMediaProgram({
      id: program.id,
      updates: { isRewatching: !program.isRewatching },
    });
    if (!res.success) toast.error(res.error);
  };

  return (
    <MediaProgramSection
      title="About"
      flex="none"
      width="16rem"
      actions={
        program && (
          <MenuButton color={colors.custom.lightGrey}>
            {(onClose) => [
              canRewatch && (
                <ListItem
                  key="rewatch"
                  text={program.isRewatching ? "Stop Rewatching" : "Start Rewatching"}
                  icon="Replay"
                  onClick={() => handleRewatch(onClose)}
                />
              ),
              <ListItem
                key="match"
                text="Match Metadata"
                icon="TravelExplore"
                onClick={() => handleMetaModalOpen(onClose)}
              />,
              <ListItem
                key="refresh"
                text="Refresh Metadata"
                icon="Refresh"
                onClick={() => handleRefreshMeta(onClose)}
              />,
              <ListItem
                key="delete"
                text="Delete"
                icon="Delete"
                onClick={() => handleDelete(onClose)}
                color={colors.custom.red}
                iconProps={{ color: colors.custom.red }}
              />,
            ]}
          </MenuButton>
        )
      }
    >
      <MediaProgramAboutRows rows={rows}>
        <AboutRow
          label="Source"
          value={
            <View row align="center" spacing="0.25rem" minWidth={0}>
              <Text fontSize="0.85em" fontWeight={500}>
                {meta ? `${sourceLabel} #${meta.sourceId}` : "Not Matched"}
              </Text>

              {meta?.url && (
                <IconButton
                  name="OpenInNew"
                  size="small"
                  iconProps={{ size: "0.9em" }}
                  tooltip={`Open on ${sourceLabel}`}
                  onClick={handleOpenSource}
                />
              )}
            </View>
          }
        />
      </MediaProgramAboutRows>

      {program && (
        <MediaProgramPillGroup label="Genres">
          {genres.map((genre) => (
            <TagChip key={genre.id} tag={genre} hasEditor />
          ))}

          {sourceGenres.map((genre) => (
            <Chip key={genre} label={genre} />
          ))}

          <Button
            {...MEDIA_PROGRAM_BUTTON_PROPS}
            text={genres.length ? "Edit Genres" : "Add Genres"}
            icon={genres.length ? "Edit" : "Add"}
            onClick={handleGenresOpen}
            textColor={colors.custom.lightGrey}
          />
        </MediaProgramPillGroup>
      )}

      {program && (
        <MediaProgramPillGroup label="Program Tag">
          <ProgramTagInput />
        </MediaProgramPillGroup>
      )}

      {program?.tags.length > 0 && (
        <MediaProgramPillGroup label="Tags">
          {sortTags(program.tags, stores.tag.getCategory).map((tag) => (
            <TagChip key={tag.id} tag={tag} hasEditor />
          ))}
        </MediaProgramPillGroup>
      )}

      {isGenresOpen && <MediaProgramGenresModal onClose={handleGenresClose} />}
    </MediaProgramSection>
  );
});
