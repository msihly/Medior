import { Comp, IconButton, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { MEDIA_PROGRAM_META_SOURCES, MediaProgramMetaSource } from "medior/utils/common";
import { ConfigKey } from "medior/utils/server";

const CONFIG_KEY = "mediaPrograms.metaSourceOrder" as ConfigKey;

/** Orders the metadata sources, each moved up or down past its neighbor. */
export const SourceOrder = Comp(() => {
  const stores = useStores();
  const store = stores.home.settings;

  // Sources missing from a saved order follow it, as matching reads them last.
  const order = [
    ...new Set([
      ...store.mediaPrograms.metaSourceOrder,
      ...MEDIA_PROGRAM_META_SOURCES.map(({ value }) => value),
    ]),
  ];

  const moveSource = (index: number, offset: number) => {
    const next = [...order];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    store.update({ [CONFIG_KEY]: next });
  };

  return (
    <View column spacing="0.3rem">
      {order.map((source: MediaProgramMetaSource, index) => (
        <View key={source} row align="center" spacing="0.5rem">
          <IconButton
            name="ArrowUpward"
            onClick={() => moveSource(index, -1)}
            disabled={index === 0}
          />

          <IconButton
            name="ArrowDownward"
            onClick={() => moveSource(index, 1)}
            disabled={index === order.length - 1}
          />

          <Text>{MEDIA_PROGRAM_META_SOURCES.find(({ value }) => value === source)?.label}</Text>
        </View>
      ))}
    </View>
  );
});
