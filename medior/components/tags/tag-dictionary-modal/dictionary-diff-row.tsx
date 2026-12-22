import { Comp, Icon, TabButton, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { TagDictionaryDiff, TagDictionaryField } from "medior/utils/common";
import { DictionaryDiffValue } from "./dictionary-diff-value";

const ADDITION_FIELDS: TagDictionaryField[] = ["aliases", "options", "parents"];

const FIELD_LABELS: Record<TagDictionaryField, string> = {
  aliases: "Aliases",
  color: "Color",
  entry: "Entry",
  icon: "Icon",
  inheritable: "Inheritable",
  label: "Label",
  options: "Options",
  parents: "Parents",
  sortRank: "Sort Rank",
};

export interface DictionaryDiffRowProps {
  diff: TagDictionaryDiff;
}

export const DictionaryDiffRow = Comp(({ diff }: DictionaryDiffRowProps) => {
  const stores = useStores();
  const store = stores.tag.dictionary;

  const choice = store.decisions[diff.key];
  const isAddition = ADDITION_FIELDS.includes(diff.field);
  const label = diff.field === "entry" ? diff.categoryLabel : FIELD_LABELS[diff.field];
  const mine =
    diff.field === "label" ? `Keep ${diff.mine}, add ${diff.dictionary} as an alias` : diff.mine;

  const handleDictionary = () => store.setChoice(diff.key, "dictionary");

  const handleMine = () => store.setChoice(diff.key, "mine");

  return (
    <View row align="center" spacing="0.5rem">
      <Text preset="sub-text" width="7rem" flexShrink={0}>
        {label}
      </Text>

      <DictionaryDiffValue field={diff.field} value={mine} />

      <Icon
        name={isAddition ? "Add" : "ArrowForward"}
        color={colors.custom.lightGrey}
        size="1.2em"
      />

      <DictionaryDiffValue field={diff.field} value={diff.dictionary} />

      <View row spacing="0.2rem">
        <TabButton
          text={isAddition ? "Skip" : "Keep Mine"}
          isActive={choice === "mine"}
          onClick={handleMine}
          width="6rem"
        />

        <TabButton
          text={isAddition ? "Add" : "Use Dictionary"}
          isActive={choice === "dictionary"}
          onClick={handleDictionary}
          width="8rem"
        />
      </View>
    </View>
  );
});
