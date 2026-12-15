import type { ImportStatus } from "medior/server/database";

export const RESULT_STATUSES = [
  "COMPLETE",
  "DUPLICATE",
  "DELETED",
  "ERROR",
] satisfies ImportStatus[];

export type ResultStatusCounts = Record<(typeof RESULT_STATUSES)[number], number>;
