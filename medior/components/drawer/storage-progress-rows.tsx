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
              {isResults ? (
                <Chip label={formatFilesAndBytes(progress.copiedCount, progress.copiedBytes)} />
              ) : (
                <>
                  <Chip
                    label={Fmt.commas(progress.copiedCount)}
                    denominator={Fmt.commas(progress.copyCount)}
                  />

                  <Chip
                    label={Fmt.bytes(progress.copiedBytes)}
                    denominator={Fmt.bytes(progress.copyBytes)}
                  />
                </>
              )}
            </Row>

            <UniformList row spacing="1rem">
              {moves && (
                <Row label="Moved">
                  {isMoving ? (
                    <>
                      <Chip label={getCountLabel(moves.movedCount, "file")} />

                      <Chip
                        label={Fmt.bytes(moves.copiedBytes)}
                        denominator={Fmt.bytes(moves.totalBytes)}
                      />
                    </>
                  ) : (
                    <Chip label={formatFilesAndBytes(moves.movedCount, moves.movedBytes)} />
                  )}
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
