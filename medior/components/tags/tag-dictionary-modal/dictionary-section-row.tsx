import { useState } from "react";
import { Card, Checkbox, Chip, Comp, IconButton, TagChip, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { makeClasses, toast } from "medior/utils/client";
import {
  Fmt,
  getTagNameKey,
  TagDictionarySection,
  TagDictionarySectionTag,
} from "medior/utils/common";
import { DictionaryItemCard } from "./dictionary-item-card";

export interface DictionarySectionRowProps {
  section: TagDictionarySection;
}

export const DictionarySectionRow = Comp(({ section }: DictionarySectionRowProps) => {
  const stores = useStores();
  const store = stores.tag.dictionary;

  const { css } = useClasses(null);

  const [isExpanded, setIsExpanded] = useState(false);

  const isPicked = store.sectionLabels.includes(section.label);
  const newCount = section.tags.filter((tag) => tag.isNew).length;
  const differKeys = new Set(
    section.tags.filter((tag) => tag.isDiffer).map((tag) => getTagNameKey(tag.label)),
  );
  const items = store.preview.items.filter((item) => differKeys.has(getTagNameKey(item.label)));
  const addedText = section.addedSections
    .map(({ label, tags }) => `${Fmt.commas(tags.length)} from ${label}`)
    .join(", ");

  const groups = new Map<string, TagDictionarySectionTag[]>();

  for (const tag of section.tags) groups.set(tag.group, [...(groups.get(tag.group) ?? []), tag]);

  for (const { label, tags } of section.addedSections) groups.set(`From ${label}`, tags);

  const getIsUpdated = (tag: TagDictionarySectionTag) =>
    tag.updates.some(({ choices, key }) => choices.includes(store.decisions[key]));

  const getBadge = (tag: TagDictionarySectionTag) =>
    tag.isNew ? "new" : getIsUpdated(tag) ? "updated" : null;

  const handleExpand = () => setIsExpanded(!isExpanded);

  const handlePick = async () => {
    const res = await store.toggleSection(section.label);
    if (!res.success) toast.error(res.error);
  };

  return (
    <Card column flex="none" spacing="0.5rem" width="100%">
      <View row align="center" spacing="0.5rem">
        <Checkbox label={section.label} checked={isPicked} setChecked={handlePick} flex={1} />

        <Chip label={`${Fmt.commas(newCount)} New`} width="7rem" />

        <Chip label={`${Fmt.commas(differKeys.size)} Differ`} width="7rem" />

        <Chip label={`${Fmt.commas(section.tags.length - newCount)} In Library`} width="8.5rem" />

        <IconButton
          name={isExpanded ? "ExpandLess" : "ExpandMore"}
          tooltip={isExpanded ? "Hide Tags" : "Show Tags"}
          onClick={handleExpand}
        />
      </View>

      {isPicked && addedText && <Text preset="sub-text">{`Also adds ${addedText}`}</Text>}

      {isExpanded && (
        <View column spacing="0.75rem">
          {[...groups].map(([label, tags]) => (
            <View key={label} column spacing="0.3rem">
              <Text preset="sub-text">{label}</Text>

              <View row wrap="wrap" spacing="0.3rem" className={css.tags}>
                {tags.map((tag) => (
                  <TagChip
                    key={tag.label}
                    tag={{ label: tag.label }}
                    badge={getBadge(tag)}
                    color={tag.category?.color}
                    icon={tag.category?.icon}
                  />
                ))}
              </View>
            </View>
          ))}
        </View>
      )}

      {isExpanded && items.map((item) => <DictionaryItemCard key={item.label} item={item} />)}
    </Card>
  );
});

const useClasses = makeClasses({
  tags: {
    rowGap: "0.3rem",
  },
});
