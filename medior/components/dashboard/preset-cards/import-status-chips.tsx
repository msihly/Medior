import { Chip, IMPORT_STATUSES, TooltipWrapper } from "medior/components";
import { Fmt } from "medior/utils/common";
import { RESULT_STATUSES, ResultStatusCounts } from "./import-status";

export const ImportStatusChips = ({ counts }: { counts: ResultStatusCounts }) => (
  <>
    {RESULT_STATUSES.map((status) => (
      <TooltipWrapper key={status} tooltip={IMPORT_STATUSES[status].label}>
        <Chip
          icon={IMPORT_STATUSES[status].icon}
          label={Fmt.commas(counts[status])}
          bgColor={counts[status] ? IMPORT_STATUSES[status].color : undefined}
          width="5rem"
        />
      </TooltipWrapper>
    ))}
  </>
);
