import { useEffect, useState } from "react";
import { Card, Chip, Comp, DropdownOption, Text, TextProps, View } from "medior/components";
import { ImportEditorStore } from "medior/store";
import { colors, useCancellableLoad } from "medior/utils/client";
import { Fmt, getMediaProgramDetails, MediaProgramOption } from "medior/utils/common";
import { rpc } from "medior/utils/server";
import { NEW_PROGRAM, WIDTHS } from "./media-program-plans/constants";
import { MediaProgramPlanRow } from "./media-program-plans/media-program-plan-row";

const COLUMN_PROPS: Partial<TextProps> = {
  color: colors.custom.lightGrey,
  fontSize: "0.8em",
  fontWeight: 500,
  textAlign: "center",
};

export interface MediaProgramPlansProps {
  store: ImportEditorStore;
}

export const MediaProgramPlans = Comp(({ store }: MediaProgramPlansProps) => {
  const [programs, setPrograms] = useState<MediaProgramOption[]>([]);

  const load = useCancellableLoad();

  const programOptions: DropdownOption[] = [
    { label: "New", value: NEW_PROGRAM },
    ...programs.map((program) => ({
      label: [program.name, getMediaProgramDetails(program)].filter(Boolean).join(" · "),
      value: program.id,
    })),
  ];

  useEffect(() => {
    load.run(async (signal) => {
      const res = await rpc.listMediaProgramOptions(undefined, { signal });
      if (!res.success) throw new Error(res.error);

      signal.throwIfAborted();
      setPrograms(res.data);
    });
  }, [store.mediaPrograms]);

  return (
    <Card
      flex="none"
      spacing="0.3rem"
      header={
        <View row align="center" spacing="0.5rem">
          <Text preset="title">{"Media Programs"}</Text>

          <Chip label={Fmt.commas(store.mediaPrograms.length)} height="1.5em" />
        </View>
      }
    >
      <View row spacing="0.5rem">
        <Text {...COLUMN_PROPS} flex={1}>
          {"Name"}
        </Text>

        <Text {...COLUMN_PROPS} width={WIDTHS.year}>
          {"Year"}
        </Text>

        <Text {...COLUMN_PROPS} width={WIDTHS.detail}>
          {"Type"}
        </Text>

        <Text {...COLUMN_PROPS} width={WIDTHS.detail}>
          {"Medium"}
        </Text>

        <Text {...COLUMN_PROPS} width={WIDTHS.detail}>
          {"Language"}
        </Text>

        <Text {...COLUMN_PROPS} width={WIDTHS.detail}>
          {"Watch Status"}
        </Text>

        <Text {...COLUMN_PROPS} width={WIDTHS.count}>
          {"Seasons"}
        </Text>

        <Text {...COLUMN_PROPS} width={WIDTHS.count}>
          {"Files"}
        </Text>

        <Text {...COLUMN_PROPS} width={WIDTHS.program}>
          {"Program"}
        </Text>
      </View>

      <View column maxHeight="20rem" overflow="hidden auto" spacing="0.5rem">
        {store.mediaPrograms.map((plan) => (
          <MediaProgramPlanRow
            key={plan.folderPath}
            plan={plan}
            programOptions={programOptions}
            programs={programs}
            store={store}
          />
        ))}
      </View>
    </Card>
  );
});
