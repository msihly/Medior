import {
  Checkbox,
  Chip,
  Comp,
  Dropdown,
  DropdownOption,
  Input,
  MultiActionButton,
  Text,
  View,
} from "medior/components";
import { MuxEditorTrack, MuxTrackRow, useStores } from "medior/store";
import { getMuxSetLabel } from "../get-mux-set-label";

const getSharedValue = <Key extends keyof MuxEditorTrack>(tracks: MuxEditorTrack[], key: Key) =>
  tracks.every((track) => track[key] === tracks[0][key]) ? tracks[0][key] : undefined;

interface MuxTrackRowItemProps {
  languageOptions: DropdownOption[];
  row: MuxTrackRow;
}

export const MuxTrackRowItem = Comp(({ languageOptions, row }: MuxTrackRowItemProps) => {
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
