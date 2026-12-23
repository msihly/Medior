import { ReactNode } from "react";
import { Chip, Comp, Settings, Text, UniformList, View } from "medior/components";
import { colors } from "medior/utils/client";
import {
  Fmt,
  formatBackupStep,
  formatStorageProgressPercent,
  formatStorageProgressTimes,
  formatStorageStep,
  getCountLabel,
  StorageProgress,
} from "medior/utils/common";
import { CheckedRow } from "./storage-progress-rows/checked-row";
import { Row } from "./storage-progress-rows/row";

export interface StorageProgressRowsProps {
  children?: ReactNode;
  footer?: ReactNode;
  isFinished?: boolean;
  progress: StorageProgress;
}

const formatFilesAndBytes = (count: number, bytes: number) =>
  `${getCountLabel(count, "file")} · ${Fmt.bytes(bytes ?? 0)}`;

export const StorageProgressRows = Comp(
  ({ children, footer, isFinished, progress }: StorageProgressRowsProps) => {
    const moves = progress.kind === "mirror" ? progress.moves : null;
    const isResults = isFinished && (progress.kind === "backup" || !!moves);
    const isMoving = !isResults && progress.phase === "storage";
    const step =
      progress.kind === "backup"
        ? formatBackupStep(progress)
        : progress.kind === "mirror" && moves
          ? formatStorageStep(progress)
          : null;

    return (
      <View column spacing="0.3rem">
        {step && !isResults && (
          <Text color={colors.custom.lightGrey} fontSize="0.8em">
            {step}
          </Text>
        )}

        {progress.kind === "backup" || progress.kind === "mirror" ? (
          <Settings.LabelColumns>
            <CheckedRow
              bytesPerSecond={progress.bytesPerSecond}
              isResults={isResults}
              progress={progress}
            />

            <Row label="Copied">
              <Chip
                label={
                  isResults
                    ? formatFilesAndBytes(progress.copiedCount, progress.copiedBytes)
                    : `${Fmt.commas(progress.copiedCount)} / ${Fmt.commas(progress.copyCount)} · ${Fmt.bytes(progress.copiedBytes)} / ${Fmt.bytes(progress.copyBytes)}`
                }
              />
            </Row>

            <UniformList row spacing="1rem">
              {moves && (
                <Row label="Moved">
                  <Chip
                    label={
                      isMoving
                        ? `${getCountLabel(moves.movedCount, "file")} · ${Fmt.bytes(moves.copiedBytes)} / ${Fmt.bytes(moves.totalBytes)}`
                        : formatFilesAndBytes(moves.movedCount, moves.movedBytes)
                    }
                  />
                </Row>
              )}

              {moves && (
                <Row label="Unmoved">
                  <Chip label={formatFilesAndBytes(moves.skippedCount, moves.skippedBytes)} />
                </Row>
              )}

              <Row label="Removed">
                <Chip label={formatFilesAndBytes(progress.removedCount, progress.removedBytes)} />
              </Row>
            </UniformList>
          </Settings.LabelColumns>
        ) : progress.kind === "relocation" ? (
          <Settings.LabelColumns>
            {(progress.phase === "comparing" || progress.folderCount > 0) && (
              <CheckedRow progress={progress} />
            )}

            <Row label="Moved">
              <Chip label={formatStorageProgressPercent(progress)} width="3.5rem" />

              <Chip
                label={Fmt.commas(progress.movedCount)}
                denominator={Fmt.commas(progress.recordCount)}
              />

              <Text color={colors.custom.lightGrey} fontSize="0.8em">
                {`${Fmt.commas(Math.round(progress.movedPerSecond))} records/s`}
              </Text>
            </Row>
          </Settings.LabelColumns>
        ) : null}

        {children}

        <View row align="center" justify="space-between" spacing="1rem">
          <Text color={colors.custom.lightGrey} fontSize="0.8em">
            {formatStorageProgressTimes(progress, isResults)}
          </Text>

          {footer}
        </View>
      </View>
    );
  },
);
