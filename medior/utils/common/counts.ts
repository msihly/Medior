import { Fmt } from "trabecula/utils/common";

/** A count with its noun, such as "1 job" or "12 Tracks". */
export const getCountLabel = (count: number, noun: string) =>
  `${Fmt.commas(count)} ${noun}${count === 1 ? "" : "s"}`;
