import { useState } from "react";
import {
  Card,
  Comp,
  SEARCH_HEADER_PROPS,
  Settings,
  TabButton,
  Text,
  UniformList,
  View,
} from "medior/components";
import { colors } from "medior/utils/client";
import { HELP_TOPICS } from "./topics";

export const HelpView = Comp(() => {
  const [topic, setTopic] = useState(HELP_TOPICS[0]);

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
        {HELP_TOPICS.map((item) => (
          <TabButton
            key={item.label}
            text={item.label}
            icon={item.icon}
            onClick={() => setTopic(item)}
            isActive={item === topic}
            justify="flex-start"
            padding={{ all: "0.5rem 0.7rem" }}
          />
        ))}
      </Card>

      <Settings.Section key={topic.label}>
        {topic.sections.map((section) => (
          <Settings.Group key={section.title} title={section.title}>
            {section.entries.map((entry) => (
              <Settings.Field
                key={entry.label}
                label={entry.label}
                labelProps={{ bold: true }}
                alignTop
                wide
              >
                <View column flex={1} minWidth={0} spacing="0.3rem" padding={{ top: "0.5rem" }}>
                  <Text whiteSpace="normal">{entry.summary}</Text>

                  {entry.details.map((detail) => (
                    <Text key={detail} preset="sub-text" whiteSpace="normal">
                      {detail}
                    </Text>
                  ))}
                </View>
              </Settings.Field>
            ))}
          </Settings.Group>
        ))}
      </Settings.Section>
    </Card>
  );
});
