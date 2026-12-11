import {
  CenteredText,
  Checkbox,
  Chip,
  Comp,
  Dropdown,
  DropdownOption,
  Input,
  MediaProgramSection,
  MultiActionButton,
  Radio,
  Text,
  View,
} from "medior/components";
import { MuxEditorTarget, MuxEditorTrack, MuxTrackRow, useStores } from "medior/store";
import { getMuxLanguageOptions, MUX_STREAM_TYPES } from "medior/utils/common";
import { getMuxSetLabel } from "./mux-file-list";

/** The value every track shares, or undefined when they differ. */
const getSharedValue = <Key extends keyof MuxEditorTrack>(tracks: MuxEditorTrack[], key: Key) =>
  tracks.every((track) => track[key] === tracks[0][key]) ? tracks[0][key] : undefined;

/** The selected files' tracks by type in rows edited together, then where their chapters and bookmarks come from. */
export const MuxTracks = Comp(() => {
  const stores = useStores();
  const store = stores.file.muxer;

  const languageOptions = getMuxLanguageOptions(
    store.rows.flatMap((row) => row.tracks.map((track) => track.language)),
  );
  const sections = MUX_STREAM_TYPES.map(({ label, value }) => ({
    label,
    rows: store.rows.filter((row) => row.tracks[0].stream.type === value),
  })).filter(({ rows }) => rows.length);

  return (
    <MediaProgramSection title="Tracks" flex={1} minWidth={0} minHeight={0}>
      {!store.selectedTargets.length ? (
        <CenteredText text="Select files to edit their tracks" />
      ) : (
        <View column flex={1} minHeight={0} spacing="1rem" overflow="hidden auto">
          {sections.map(({ label, rows }) => (
            <View key={label} column spacing="0.3rem">
              <Text preset="detail-label">{label}</Text>

              {rows.map((row) => (
                <MuxTrackRowItem key={row.key} languageOptions={languageOptions} row={row} />
              ))}
            </View>
          ))}

          <MuxSourceRows kind="chapters" />

          <MuxSourceRows kind="bookmarks" />
        </View>
      )}
    </MediaProgramSection>
  );
});

interface MuxTrackRowItemProps {
  languageOptions: DropdownOption[];
  row: MuxTrackRow;
}

/** A row of like tracks of the selected files, checked, edited, and moved together. Values the tracks don't share show as mixed until set. */
const MuxTrackRowItem = Comp(({ languageOptions, row }: MuxTrackRowItemProps) => {
  const stores = useStores();
  const store = stores.file.muxer;

  const [track] = row.tracks;
  const { stream } = track;
  const fileCount = row.tracks.length;
  const checkedCount = row.tracks.filter((cur) => cur.isChecked).length;
  const defaultCount = row.tracks.filter((cur) => cur.isDefault).length;
  const forcedCount = row.tracks.filter((cur) => cur.isForced).length;
  const language = getSharedValue(row.tracks, "language");
  const title = getSharedValue(row.tracks, "title");
  const description = [
    stream.codec,
    stream.details,
    stream.isCover && "Cover",
    track.sidecarPath && "Companion File",
  ]
    .filter(Boolean)
    .join(" · ");

  const handleChecked = (isChecked: boolean) => store.updateRow(row, { isChecked });

  const handleDefault = (isDefault: boolean) => store.updateRow(row, { isDefault });

  const handleForced = (isForced: boolean) => store.updateRow(row, { isForced });

  const handleLanguage = (value: string) => store.updateRow(row, { language: value || null });

  const handleMoveDown = () => store.moveRow(row, true);

  const handleMoveUp = () => store.moveRow(row, false);

  const handleTitle = (value: string) => store.updateRow(row, { title: value || null });

  return (
    <View row align="center" spacing="0.5rem">
      <Checkbox
        checked={checkedCount === fileCount}
        indeterminate={checkedCount > 0 && checkedCount < fileCount}
        setChecked={handleChecked}
        flex="none"
        width="auto"
      />

      <Chip label={getMuxSetLabel(track.setIndex)} width="4.5rem" />

      <Text width="13rem" flexShrink={0} tooltip={track.sidecarPath ?? description}>
        {description}
      </Text>

      {stream.type === "attachment" ? (
        <View flex={1} />
      ) : (
        <>
          <Dropdown
            dense
            withClearButton
            options={languageOptions}
            value={language ?? ""}
            setValue={handleLanguage}
            placeholder={language === undefined ? "Mixed" : "Language"}
            width="14rem"
          />

          <Input
            dense
            value={title ?? ""}
            setValue={handleTitle}
            placeholder={title === undefined ? "Mixed" : "Title"}
            flex={1}
          />

          <Checkbox
            label="Default"
            checked={defaultCount === fileCount}
            indeterminate={defaultCount > 0 && defaultCount < fileCount}
            setChecked={handleDefault}
            flex="none"
            width="auto"
          />

          <Checkbox
            label="Forced"
            checked={forcedCount === fileCount}
            indeterminate={forcedCount > 0 && forcedCount < fileCount}
            setChecked={handleForced}
            flex="none"
            width="auto"
          />
        </>
      )}

      <MultiActionButton name="ArrowUpward" tooltip="Move Earlier" onClick={handleMoveUp} />

      <MultiActionButton name="ArrowDownward" tooltip="Move Later" onClick={handleMoveDown} />

      <Chip label={fileCount} denominator={store.selectedTargets.length} width="5.5rem" />
    </View>
  );
});

interface MuxSourceRowsProps {
  kind: "bookmarks" | "chapters";
}

/** Picks the set whose paired files the selected files take chapters or bookmarks from, or none, with how many of those files have any. */
const MuxSourceRows = Comp(({ kind }: MuxSourceRowsProps) => {
  const stores = useStores();
  const store = stores.file.muxer;

  const isChapters = kind === "chapters";
  const targets = store.selectedTargets;
  const setIndexes = [...store.sets.keys(), null];

  const getHasSource = (target: MuxEditorTarget, setIndex: number) => {
    const file = store.getPairedFile(target, setIndex);

    return isChapters
      ? file?.chapterCount > 0
      : file?.bookmarkCount > 0 || file?.potPlayerBookmarkCount > 0;
  };

  const getSetIndex = (target: MuxEditorTarget) =>
    isChapters ? target.chapterSet : target.bookmarkSet;

  const handleSet = (setIndex: number | null) =>
    isChapters ? store.setChapterSet(setIndex) : store.setBookmarkSet(setIndex);

  return (
    <View column spacing="0.3rem">
      <Text preset="detail-label">{isChapters ? "Chapters" : "Bookmarks"}</Text>

      {setIndexes.map((setIndex) => (
        <View key={String(setIndex)} row align="center" spacing="0.5rem">
          <Radio
            label={setIndex === null ? "None" : getMuxSetLabel(setIndex)}
            checked={targets.every((target) => getSetIndex(target) === setIndex)}
            setChecked={() => handleSet(setIndex)}
            flex="none"
            width="8rem"
          />

          {setIndex !== null && (
            <Chip
              label={targets.filter((target) => getHasSource(target, setIndex)).length}
              denominator={targets.length}
              width="5.5rem"
            />
          )}
        </View>
      ))}
    </View>
  );
});
