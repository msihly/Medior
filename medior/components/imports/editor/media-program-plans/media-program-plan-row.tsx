import {
  Chip,
  Comp,
  Dropdown,
  DropdownOption,
  Input,
  MediaProgramDropdown,
  NumInput,
  View,
} from "medior/components";
import { colors } from "medior/utils/client";
import {
  Fmt,
  MEDIA_PROGRAM_WATCH_STATUSES,
  MediaProgramOption,
  MediaProgramPlan,
  MediaProgramWatchStatus,
} from "medior/utils/common";
import type { MediaProgramPlansProps } from "../media-program-plans";
import { NEW_PROGRAM, WIDTHS } from "./constants";

interface MediaProgramPlanRowProps extends MediaProgramPlansProps {
  plan: MediaProgramPlan;
  programOptions: DropdownOption[];
  programs: MediaProgramOption[];
}

export const MediaProgramPlanRow = Comp(
  ({ plan, programOptions, programs, store }: MediaProgramPlanRowProps) => {
    const isDisabled = store.isDisabled;

    const handleLanguage = (language: string) =>
      store.updateMediaProgram(plan.folderPath, { language });

    const handleMedium = (medium: string) => store.updateMediaProgram(plan.folderPath, { medium });

    const handleName = (name: string) => store.updateMediaProgram(plan.folderPath, { name });

    const handleProgram = (id: string) =>
      store.pickMediaProgram(
        plan.folderPath,
        programs.find((program) => program.id === id) ?? null,
      );

    const handleType = (type: string) => store.updateMediaProgram(plan.folderPath, { type });

    const handleWatchStatus = (watchStatus: MediaProgramWatchStatus) =>
      store.updateMediaProgram(plan.folderPath, { watchStatus });

    const handleYear = (year: number) => store.updateMediaProgram(plan.folderPath, { year });

    return (
      <View row align="center" spacing="0.5rem">
        <Input
          value={plan.name}
          setValue={handleName}
          disabled={isDisabled}
          error={!plan.name.trim()}
          flex={1}
          dense
        />

        <NumInput
          value={plan.year}
          setValue={handleYear}
          disabled={isDisabled}
          minValue={1800}
          maxValue={9999}
          textAlign="center"
          width={WIDTHS.year}
          dense
        />

        <MediaProgramDropdown
          field="types"
          value={plan.type}
          setValue={handleType}
          disabled={isDisabled}
          width={WIDTHS.detail}
          dense
        />

        <MediaProgramDropdown
          field="mediums"
          value={plan.medium}
          setValue={handleMedium}
          disabled={isDisabled}
          width={WIDTHS.detail}
          dense
        />

        <MediaProgramDropdown
          field="languages"
          value={plan.language}
          setValue={handleLanguage}
          disabled={isDisabled}
          width={WIDTHS.detail}
          dense
        />

        <Dropdown
          options={[...MEDIA_PROGRAM_WATCH_STATUSES]}
          value={plan.watchStatus}
          setValue={handleWatchStatus}
          disabled={isDisabled}
          width={WIDTHS.detail}
          dense
        />

        <View row justify="center" width={WIDTHS.count}>
          <Chip label={Fmt.commas(plan.seasonLabels.length)} height="1.5em" />
        </View>

        <View row justify="center" width={WIDTHS.count}>
          <Chip label={Fmt.commas(plan.fileCount)} height="1.5em" />
        </View>

        {plan.isFolderMatch ? (
          <View row justify="center" width={WIDTHS.program}>
            <Chip label="Existing" height="1.5em" color={colors.custom.lightBlue} />
          </View>
        ) : (
          <Dropdown
            options={programOptions}
            value={plan.existingId ?? NEW_PROGRAM}
            setValue={handleProgram}
            disabled={isDisabled}
            width={WIDTHS.program}
            dense
          />
        )}
      </View>
    );
  },
);
