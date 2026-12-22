import { Card, Comp, TabButton, TagChip, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { getTagDictionaryMatchKey, TagDictionaryItem } from "medior/utils/common";
import { DictionaryDiffRow } from "./dictionary-diff-row";

export interface DictionaryItemCardProps {
  item: TagDictionaryItem;
}

export const DictionaryItemCard = Comp(({ item }: DictionaryItemCardProps) => {
  const stores = useStores();
  const store = stores.tag.dictionary;

  const matchKey = getTagDictionaryMatchKey(item.label);
  const matchId = item.isExact ? item.matches[0].id : store.decisions[matchKey];
  const match = item.matches.find(({ id }) => id === matchId);

  const handleMatch = async (value: string) => {
    const res = await store.setMatchChoice({ key: matchKey, value });
    if (!res.success) toast.error(res.error);
  };

  return (
    <Card column flex="none" spacing="0.5rem" width="100%">
      <View row align="center" spacing="0.5rem">
        {item.isExact ? (
          <TagChip tag={{ id: match.id, label: match.label }} hasEditor />
        ) : (
          <>
            <TagChip
              tag={{ label: item.label }}
              color={item.category?.color}
              icon={item.category?.icon}
            />

            <Text color={colors.custom.lightGrey}>{"matches"}</Text>

            {item.matches.map((candidate) => (
              <TabButton
                key={candidate.id}
                text={`Use ${candidate.label}`}
                isActive={matchId === candidate.id}
                onClick={() => handleMatch(candidate.id)}
              />
            ))}

            <TabButton
              text={`Create ${item.label}`}
              isActive={matchId === "dictionary"}
              onClick={() => handleMatch("dictionary")}
            />
          </>
        )}
      </View>

      {match?.diffs.map((diff) => (
        <DictionaryDiffRow key={diff.key} diff={diff} />
      ))}

      {match?.blockedParentLabels.length > 0 && (
        <Text color={colors.custom.lightGrey} whiteSpace="normal">
          {`Skipped parents that would make a cycle: ${match.blockedParentLabels.join(", ")}`}
        </Text>
      )}
    </Card>
  );
});
