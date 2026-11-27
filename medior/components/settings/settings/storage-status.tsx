import { BackgroundOperationSchema } from "medior/_generated/server";
import { Comp, Text } from "medior/components";
import { StorageProgressRows } from "medior/components/drawer/storage-progress-rows";
import { colors } from "medior/utils/client";

export interface StorageStatusProps {
  operation: BackgroundOperationSchema;
}

/** A queued or running storage operation's progress in the rows its Activity card shows, or why it's waiting, under the setting that started it. */
export const StorageStatus = Comp(({ operation }: StorageStatusProps) =>
  operation.status === "RUNNING" && operation.progress ? (
    <StorageProgressRows progress={operation.progress} />
  ) : (
    <Text color={colors.custom.lightGrey} fontSize="0.8em" whiteSpace="normal">
      {operation.message ?? "Queued"}
    </Text>
  ),
);
