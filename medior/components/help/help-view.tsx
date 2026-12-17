import { useState } from "react";
import {
  Card,
  Comp,
  Input,
  SEARCH_HEADER_PROPS,
  Settings,
  TabButton,
  Text,
  UniformList,
  View,
} from "medior/components";
import { colors } from "medior/utils/client";
import { HelpEntryField } from "./help-view/help-entry-field";
import { HELP_TOPICS } from "./topics";
import { searchHelpTopics } from "./topics/search";
import type { HelpTopic } from "./topics/types";

export const HelpView = Comp(() => {
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState(HELP_TOPICS[0]);

  const isSearching = query.trim().length > 0;
  const results = searchHelpTopics(query);

  const handleTopicClick = (item: HelpTopic) => {
    setQuery("");
    setTopic(item);
  };

  return (
    <Card
      row
      justify="center"
      flex={1}
      minHeight={0}
      overflow="hidden"
      spacing="1rem"
      bgColor={colors.background}
      headerProps={SEARCH_HEADER_PROPS}
      header={
        <UniformList row flex={1} justify="space-between">
          <View row />

          <View row justify="center" align="center">
            <Text preset="title">{"Help"}</Text>
          </View>

          <View row justify="flex-end" />
        </UniformList>
      }
    >
      <Card flex="none" width="17rem" spacing="0.3rem" overflow="hidden auto">
        <Input value={query} setValue={setQuery} placeholder="Search" dense />

        {HELP_TOPICS.map((item) => (
          <TabButton
            key={item.label}
            text={item.label}
            icon={item.icon}
            onClick={() => handleTopicClick(item)}
            isActive={!isSearching && item === topic}
            justify="flex-start"
            padding={{ all: "0.5rem 0.7rem" }}
          />
        ))}
      </Card>

      {isSearching ? (
        <Settings.Section key="search">
          {results.length ? (
            results.map((result) => (
              <Settings.Group
                key={`${result.topic.label}-${result.section.title}`}
                title={`${result.topic.label} › ${result.section.title}`}
              >
                {result.entries.map((entry) => (
                  <HelpEntryField key={entry.label} entry={entry} />
                ))}
              </Settings.Group>
            ))
          ) : (
            <Text color={colors.custom.lightGrey}>{"No matching help entries"}</Text>
          )}
        </Settings.Section>
      ) : (
        <Settings.Section key={topic.label}>
          {topic.sections.map((section) => (
            <Settings.Group key={section.title} title={section.title}>
              {section.entries.map((entry) => (
                <HelpEntryField key={entry.label} entry={entry} />
              ))}
            </Settings.Group>
          ))}
        </Settings.Section>
      )}
    </Card>
  );
});
