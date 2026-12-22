import { dialog } from "@electron/remote";
import path from "path";
import {
  CenteredText,
  Checkbox,
  Chip,
  Comp,
  DataGrid,
  DataGridColumn,
  Dropdown,
  Input,
  MediaProgramSection,
  MultiActionButton,
  Text,
  View,
} from "medior/components";
import { MuxTrackRow, useStores } from "medior/store";
import { toast } from "medior/utils/client";
import {
  getCountLabel,
  getMuxLanguageLabel,
  getMuxLanguageOptions,
  MUX_STREAM_TYPES,
  MuxFile,
  SUBTITLE_EXTS,
} from "medior/utils/common";
import { getMuxSourceColor } from "./get-mux-source-color";

interface MuxTableRow {
  checkedCount: number;
  checkTotal: number;
  codec: string;
  defaultCount: number;
  fileCount: number;
  forcedCount: number;
  id: string;
  kind: "bookmarks" | "chapters" | "track";
  language: string | null | undefined;
  originals: string;
  properties: string;
  setIndex: number;
  sourceFile: string;
  title: string | null | undefined;
  trackRow: MuxTrackRow | null;
  type: string;
}

const getShared = <T,>(values: T[]) =>
  values.every((value) => value === values[0]) ? values[0] : undefined;

const getSharedText = (values: string[]) => getShared(values) ?? "Mixed";

const getSharedFlag = (values: boolean[], label: string) => {
  const shared = getShared(values);
  return shared === undefined ? `${label} (Mixed)` : shared ? label : null;
};

const getBookmarkLabel = (file: MuxFile) =>
  [
    file.bookmarkCount > 0 && getCountLabel(file.bookmarkCount, "bookmark"),
    file.potPlayerBookmarkCount > 0 &&
      getCountLabel(file.potPlayerBookmarkCount, "PotPlayer bookmark"),
  ]
    .filter(Boolean)
    .join(" · ");

export const MuxTracks = Comp(() => {
  const stores = useStores();
  const store = stores.file.muxer;

  const targets = store.selectedTargets;
  const languageOptions = getMuxLanguageOptions(
    store.rows.flatMap((row) => row.tracks.map((track) => track.language)),
  );

  const makeTrackRow = (row: MuxTrackRow): MuxTableRow => {
    const [track] = row.tracks;
    const { stream } = track;
    const streams = row.tracks.map((cur) => cur.stream);
    const originals = [
      stream.language
        ? `${getMuxLanguageLabel(stream.language)} (${stream.language})`
        : "No Language",
      stream.title,
      getSharedFlag(
        streams.map((cur) => cur.isDefault),
        "Default",
      ),
      getSharedFlag(
        streams.map((cur) => cur.isForced),
        "Forced",
      ),
    ];

    return {
      checkedCount: row.tracks.filter((cur) => cur.isChecked).length,
      checkTotal: row.tracks.length,
      codec: stream.codec,
      defaultCount: row.tracks.filter((cur) => cur.isDefault).length,
      fileCount: row.tracks.length,
      forcedCount: row.tracks.filter((cur) => cur.isForced).length,
      id: getSharedText(streams.map((cur) => String(cur.index))),
      kind: "track",
      language: getShared(row.tracks.map((cur) => cur.language)),
      originals: `Original: ${originals.filter(Boolean).join(" · ")}`,
      properties: getSharedText(
        streams.map((cur) => [cur.details, cur.isCover && "Cover"].filter(Boolean).join(" · ")),
      ),
      setIndex: track.setIndex,
      sourceFile: getSharedText(
        row.tracks.map((cur) =>
          cur.sidecarPath ? path.basename(cur.sidecarPath) : store.files[cur.fileId].name,
        ),
      ),
      title: getShared(row.tracks.map((cur) => cur.title)),
      trackRow: row,
      type: MUX_STREAM_TYPES.find(({ value }) => value === stream.type).label,
    };
  };

  const makeSourceRows = (kind: "bookmarks" | "chapters"): MuxTableRow[] =>
    store.sets.flatMap((_, setIndex) => {
      const files = targets
        .map((target) => store.getPairedFile(target, setIndex))
        .filter((file) =>
          kind === "chapters"
            ? file?.chapterCount > 0
            : file?.bookmarkCount > 0 || file?.potPlayerBookmarkCount > 0,
        );
      if (!files.length) return [];

      return [
        {
          checkedCount: targets.filter(
            (target) => (kind === "chapters" ? target.chapterSet : target.bookmarkSet) === setIndex,
          ).length,
          checkTotal: targets.length,
          codec: "",
          defaultCount: 0,
          fileCount: files.length,
          forcedCount: 0,
          id: "",
          kind,
          language: null,
          originals: "",
          properties: getSharedText(
            files.map((file) =>
              kind === "chapters"
                ? getCountLabel(file.chapterCount, "chapter")
                : getBookmarkLabel(file),
            ),
          ),
          setIndex,
          sourceFile: getSharedText(files.map((file) => file.name)),
          title: null,
          trackRow: null,
          type: kind === "chapters" ? "Chapters" : "Bookmarks",
        },
      ];
    });

  const data = [
    ...store.rows.map(makeTrackRow),
    ...makeSourceRows("chapters"),
    ...makeSourceRows("bookmarks"),
  ];

  const getHasMetadata = (row: MuxTableRow) =>
    row.kind === "track" && row.trackRow.tracks[0].stream.type !== "attachment";

  const handleAddSubtitles = async () => {
    const res = await dialog.showOpenDialog({
      filters: [{ extensions: SUBTITLE_EXTS, name: "Subtitles" }],
      properties: ["openFile", "multiSelections"],
    });
    if (res.canceled || !res.filePaths.length) return;

    const added = await store.addSubtitleFiles(res.filePaths);
    if (!added.success) toast.error(added.error);
  };

  const handleDefault = (row: MuxTableRow, isDefault: boolean) =>
    store.updateRow(row.trackRow, { isDefault });

  const handleForced = (row: MuxTableRow, isForced: boolean) =>
    store.updateRow(row.trackRow, { isForced });

  const handleKeep = (row: MuxTableRow, isChecked: boolean) => {
    if (row.kind === "chapters") store.setChapterSet(isChecked ? row.setIndex : null);
    else if (row.kind === "bookmarks") store.setBookmarkSet(isChecked ? row.setIndex : null);
    else store.updateRow(row.trackRow, { isChecked });
  };

  const handleLanguage = (row: MuxTableRow, value: string) =>
    store.updateRow(row.trackRow, { language: value || null });

  const handleTitle = (row: MuxTableRow, value: string) =>
    store.updateRow(row.trackRow, { title: value || null });

  const columns: DataGridColumn<MuxTableRow>[] = [
    {
      header: "Keep",
      key: "checkedCount",
      render: ({ row }) => (
        <Checkbox
          checked={row.checkedCount === row.checkTotal}
          indeterminate={row.checkedCount > 0 && row.checkedCount < row.checkTotal}
          setChecked={(isChecked) => handleKeep(row, isChecked)}
          flex="none"
          width="auto"
        />
      ),
      searchable: false,
      width: "3rem",
    },
    {
      header: "Src",
      key: "setIndex",
      render: ({ row }) => (
        <View
          bgColor={getMuxSourceColor(row.setIndex)}
          borderRadiuses={{ all: "0.2rem" }}
          height="1rem"
          width="1rem"
        />
      ),
      searchable: false,
      width: "2.5rem",
    },
    { header: "Type", key: "type", width: "6.5rem", wrapText: false },
    {
      header: "Codec",
      key: "codec",
      render: ({ row }) =>
        row.trackRow ? (
          <Text tooltip={row.originals} overflow="hidden" textOverflow="ellipsis">
            {row.codec}
          </Text>
        ) : null,
      searchable: false,
      width: "7rem",
    },
    { header: "Properties", key: "properties", width: "8rem", wrapText: false },
    { header: "ID", key: "id", render: ({ row }) => row.id, width: "3rem", wrapText: false },
    {
      header: "Language",
      key: "language",
      render: ({ row }) =>
        getHasMetadata(row) ? (
          <Dropdown
            dense
            withClearButton
            options={languageOptions}
            value={row.language ?? ""}
            setValue={(value) => handleLanguage(row, value)}
            placeholder={row.language === undefined ? "Mixed" : "Language"}
            width="100%"
          />
        ) : null,
      searchable: false,
      width: "12rem",
    },
    {
      header: "Title",
      key: "title",
      minWidth: "8rem",
      render: ({ row }) =>
        getHasMetadata(row) ? (
          <Input
            dense
            value={row.title ?? ""}
            setValue={(value) => handleTitle(row, value)}
            placeholder={row.title === undefined ? "Mixed" : "Title"}
            width="100%"
          />
        ) : null,
      searchable: false,
    },
    {
      header: "Default",
      key: "defaultCount",
      render: ({ row }) =>
        getHasMetadata(row) ? (
          <Checkbox
            checked={row.defaultCount === row.fileCount}
            indeterminate={row.defaultCount > 0 && row.defaultCount < row.fileCount}
            setChecked={(isDefault) => handleDefault(row, isDefault)}
            flex="none"
            width="auto"
          />
        ) : null,
      searchable: false,
      width: "4.5rem",
    },
    {
      header: "Forced",
      key: "forcedCount",
      render: ({ row }) =>
        getHasMetadata(row) ? (
          <Checkbox
            checked={row.forcedCount === row.fileCount}
            indeterminate={row.forcedCount > 0 && row.forcedCount < row.fileCount}
            setChecked={(isForced) => handleForced(row, isForced)}
            flex="none"
            width="auto"
          />
        ) : null,
      searchable: false,
      width: "4.5rem",
    },
    {
      header: "Order",
      key: "trackRow",
      render: ({ row }) =>
        row.trackRow ? (
          <View row>
            <MultiActionButton
              name="ArrowUpward"
              tooltip="Move Earlier"
              onClick={() => store.moveRow(row.trackRow, false)}
            />

            <MultiActionButton
              name="ArrowDownward"
              tooltip="Move Later"
              onClick={() => store.moveRow(row.trackRow, true)}
            />
          </View>
        ) : null,
      searchable: false,
      width: "4.5rem",
    },
    { header: "Source File", key: "sourceFile", width: "10rem", wrapText: false },
    {
      header: "Files",
      key: "fileCount",
      render: ({ row }) => (
        <Chip label={row.fileCount} denominator={targets.length} width="5.5rem" />
      ),
      searchable: false,
      width: "5.5rem",
    },
  ];

  return (
    <MediaProgramSection
      title="Tracks"
      flex={1}
      minWidth={0}
      minHeight={0}
      actions={
        <MultiActionButton
          name="Subtitles"
          tooltip="Add Subtitle Files"
          onClick={handleAddSubtitles}
          disabled={store.isLoading}
        />
      }
    >
      {!targets.length ? (
        <CenteredText text="Select files to edit their tracks" />
      ) : (
        <View column flex={1} minHeight={0} overflow="hidden auto">
          <DataGrid columns={columns} data={data} rowAlign="center" />
        </View>
      )}
    </MediaProgramSection>
  );
});
