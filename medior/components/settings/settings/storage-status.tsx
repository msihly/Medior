import { BackgroundOperationSchema } from "medior/_generated/server";
import { Comp, Text } from "medior/components";
import { StorageProgressRows } from "medior/components/drawer/storage-progress-rows";
import { colors } from "medior/utils/client";

export interface StorageStatusProps {
  operation: BackgroundOperationSchema;
}

export const StorageStatus = Comp(({ operation }: StorageStatusProps) =>
  operation.status === "RUNNING" && operation.progress ? (
    <StorageProgressRows progress={operation.progress} />
  ) : (
    <Text color={colors.custom.lightGrey} fontSize="0.8em" whiteSpace="normal">
      {operation.message ?? "Queued"}
    </Text>
  ),
);
