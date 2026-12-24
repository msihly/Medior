import { colors, CssColor } from "medior/utils/client";
import { BOOK_STATUSES, BookStatus } from "medior/utils/common";

const BOOK_STATUS_COLORS: Record<BookStatus, CssColor> = {
  finished: colors.custom.green,
  reading: colors.custom.blue,
  unread: colors.custom.grey,
};

export const getBookStatusMeta = (status: BookStatus) => ({
  bgColor: BOOK_STATUS_COLORS[status],
  label: BOOK_STATUSES.find(({ value }) => value === status)?.label,
});

export const getBookStatusChipProps = ({
  progress,
  status,
}: {
  progress: number;
  status: BookStatus;
}) => {
  const { bgColor, label } = getBookStatusMeta(status);
  const percent = Math.round(progress);

  return {
    bgColor: status === "unread" ? undefined : bgColor,
    label: status === "reading" && percent > 0 ? `${percent}%` : label,
  };
};
