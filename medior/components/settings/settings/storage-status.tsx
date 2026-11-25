import { BackgroundOperationSchema } from "medior/_generated/server";
import { Comp, Text } from "medior/components";
import { colors } from "medior/utils/client";
import { formatStorageProgressLine } from "medior/utils/common";

export interface StorageStatusProps {
  operation: BackgroundOperationSchema;
}

/** A queued or running storage operation's progress on one line, or why it's waiting, under the setting that started it. */
export const StorageStatus = Comp(({ operation }: StorageStatusProps) => (
  <Text color={colors.custom.lightGrey} fontSize="0.8em" whiteSpace="normal">
    {operation.status === "RUNNING" && operation.progress
      ? formatStorageProgressLine(operation.progress)
      : (operation.message ?? "Queued")}
  </Text>
));
