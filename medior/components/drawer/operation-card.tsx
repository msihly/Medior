import { BackgroundOperationSchema } from "medior/_generated/server";
import { Card, Chip, Comp, Icon, ProgressBar, Text, View } from "medior/components";
import { colors, makeClasses } from "medior/utils/client";
import {
  Fmt,
  formatStorageProgressPercent,
  getCountLabel,
  getIsWaitingStorageMirror,
  getStorageProgressFraction,
} from "medior/utils/common";
import { formatDate, OPERATION_STATUS_META } from "./activity-meta";
import { OperationControls } from "./operation-controls";
import { StorageProgressRows } from "./storage-progress-rows";

export const OperationCard = Comp(({ operation }: { operation: BackgroundOperationSchema }) => {
  const { css } = useClasses(null);

  const hasCountFraction =
    !operation.progress &&
    ![
      "mediaPathIndex",
      "persistenceMigration",
      "storageBackup",
      "storageBalance",
      "storageMirror",
      "storageRelocation",
      "tagFieldConversion",
    ].includes(operation.type);
  const isActive = operation.status === "PENDING" || operation.status === "RUNNING";
  const isBackup = operation.type === "storageBackup";
  const isFileWork =
    isBackup || ["importCleanup", "storageBalance", "storageMirror"].includes(operation.type);
  const isStoragePass = ["storageBalance", "storageMirror"].includes(operation.type);
  const meta = OPERATION_STATUS_META[operation.status];
  const progressFraction = operation.progress
    ? getStorageProgressFraction(operation.progress)
    : null;
  const message =
    operation.failures?.length && isStoragePass && operation.status === "COMPLETE"
      ? [
          operation.message,
          `${getCountLabel(operation.failures.length, "file")} didn't match ${operation.failures.length === 1 ? "its checksum" : "their checksums"} when copied, so ${operation.failures.length === 1 ? "it" : "they"} stayed in place.`,
        ]
          .filter(Boolean)
          .join(" ")
      : operation.failures?.length && !isBackup && !isStoragePass
        ? `${Fmt.commas(operation.failures.length)} failed and ${Fmt.commas(operation.processedCount)} completed. ${
            !isFileWork && operation.type !== "audioAnalysis"
              ? "Retry recoverable items, or remove failed transform records whose files are permanently gone."
              : ["PENDING", "RUNNING"].includes(operation.status)
                ? "Retry the failed items once the remaining work finishes."
                : operation.targetIds.length
                  ? "Close programs using these files or fix the errors below, then retry."
                  : "The failed items were requeued."
          }`
        : (operation.error ?? operation.message);

  const details = (
    <View flex={1} maxHeight="12rem" minWidth={0} overflow="hidden auto" spacing="0.5rem">
      <Text
        color={
          operation.error || getIsWaitingStorageMirror(operation)
            ? colors.custom.red
            : colors.custom.lightGrey
        }
        flex={1}
        fontSize="0.8em"
        minWidth={0}
        overflowWrap="anywhere"
        whiteSpace="pre-wrap"
      >
        {message}
      </Text>

      {operation.failures?.map((failure) => (
        <Text
          key={failure.targetId}
          color={colors.custom.red}
          fontSize="0.8em"
          minWidth={0}
          overflowWrap="anywhere"
          className={css.failure}
          whiteSpace="pre-wrap"
        >
          {isFileWork ? failure.message : `Transform ${failure.targetId}\n${failure.message}`}
        </Text>
      ))}
    </View>
  );

  const updatedText = (
    <Text color={colors.custom.lightGrey} flex="none" fontSize="0.8em">
      {`Updated ${formatDate(operation.dateModified ?? operation.dateCreated)}`}
    </Text>
  );

  return (
    <Card
      bgColor={colors.foregroundCard}
      flex="none"
      minWidth={0}
      padding={{ all: "0.6rem" }}
      spacing="0.4rem"
      width="100%"
    >
      <View row align="center" justify="space-between" spacing="1rem">
        <View row flex={1} align="center" minWidth={0} spacing="0.5rem">
          <Icon color={meta.color} name={meta.icon} />

          <Text minWidth={0} overflowWrap="anywhere" whiteSpace="normal">
            {operation.label}
          </Text>
        </View>

        <View row flex="none" align="center" spacing="0.75rem">
          <Text color={meta.color} fontSize="0.8em">
            {operation.progress && (isActive || (!isBackup && !isStoragePass))
              ? `${operation.status} · ${formatStorageProgressPercent(operation.progress)}`
              : operation.type === "mediaPathIndex"
                ? `${operation.status} · ${operation.processedCount.toLocaleString()} checked`
                : operation.status}
          </Text>

          {hasCountFraction && (
            <Chip
              label={Fmt.commas(operation.processedCount)}
              denominator={Fmt.commas(operation.totalCount)}
            />
          )}

          <OperationControls operation={operation} />
        </View>
      </View>

      {isActive ? (
        <ProgressBar
          denominator={progressFraction !== null ? 1000 : operation.totalCount}
          numerator={
            progressFraction !== null
              ? Math.round(progressFraction * 1000)
              : operation.totalCount
                ? operation.processedCount
                : 0
          }
          variant={
            progressFraction !== null || operation.totalCount ? "determinate" : "indeterminate"
          }
          viewProps={{ flex: "none" }}
        />
      ) : null}

      {operation.progress && (
        <StorageProgressRows
          footer={updatedText}
          isFinished={!isActive}
          progress={operation.progress}
        >
          {(!!message || !!operation.failures?.length) && details}
        </StorageProgressRows>
      )}

      {operation.type === "repair" && ["CANCELLED", "ERROR"].includes(operation.status) && (
        <Text whiteSpace="normal">
          {"Restart from Settings → Repair with the desired options."}
        </Text>
      )}

      {operation.type === "mediaPathIndex" && operation.status !== "COMPLETE" && (
        <Text fontSize="0.8em" whiteSpace="normal">
          {
            "Thumbnail repairs resume after indexing, so retry this if indexing fails or is cancelled."
          }
        </Text>
      )}

      {!operation.progress && (
        <View row align="flex-end" spacing="1rem">
          {details}

          {updatedText}
        </View>
      )}
    </Card>
  );
});

const useClasses = makeClasses({
  failure: {
    userSelect: "text",
  },
});
