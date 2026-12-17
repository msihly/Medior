import { Chip, IMPORT_STATUSES, TooltipWrapper, UniformList } from "medior/components";
import { Fmt } from "medior/utils/common";
import { RESULT_STATUSES, ResultStatusCounts } from "./import-status";

export const ImportStatusChips = ({ counts }: { counts: ResultStatusCounts }) => (
  <UniformList row flex={1} spacing="0.5rem">
    {RESULT_STATUSES.map((status) => (
      <TooltipWrapper
        key={status}
        tooltip={IMPORT_STATUSES[status].label}
        tooltipProps={{ flexShrink: 1 }}
      >
        <Chip
          icon={IMPORT_STATUSES[status].icon}
          label={Fmt.commas(counts[status])}
          bgColor={counts[status] ? IMPORT_STATUSES[status].color : undefined}
        />
      </TooltipWrapper>
    ))}
  </UniformList>
);
