import { Chip, Comp, Radio, Text, View } from "medior/components";
import { MuxEditorTarget, useStores } from "medior/store";
import { getMuxSetLabel } from "../get-mux-set-label";

interface MuxSourceRowsProps {
  kind: "bookmarks" | "chapters";
}

export const MuxSourceRows = Comp(({ kind }: MuxSourceRowsProps) => {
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
