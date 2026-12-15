import { CenteredText, Comp, MediaProgramSection, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { getMuxLanguageOptions, MUX_STREAM_TYPES } from "medior/utils/common";
import { MuxSourceRows } from "./mux-tracks/mux-source-rows";
import { MuxTrackRowItem } from "./mux-tracks/mux-track-row-item";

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
