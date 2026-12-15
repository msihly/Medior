import { Chip, Comp, Settings, Text, View } from "medior/components";
import { colors } from "medior/utils/client";
import {
  Fmt,
  formatStorageProgressPercent,
  formatStorageProgressTimes,
  formatStorageStep,
  getCountLabel,
  StorageProgress,
} from "medior/utils/common";
import { CheckedRow } from "./storage-progress-rows/checked-row";
import { Row } from "./storage-progress-rows/row";

export interface StorageProgressRowsProps {
  isFinished?: boolean;
  progress: StorageProgress;
}

export const StorageProgressRows = Comp(({ isFinished, progress }: StorageProgressRowsProps) => {
  const moves = progress.kind === "mirror" ? progress.moves : null;
  const isResults = isFinished && !!moves;
  const isMoving = !isResults && progress.phase === "storage";
  const percent = formatStorageProgressPercent(progress);

  return (
    <View column spacing="0.3rem">
      {progress.kind === "mirror" && moves && !isResults && (
        <Text color={colors.custom.lightGrey} fontSize="0.8em">
          {formatStorageStep(progress)}
        </Text>
      )}

      {progress.kind === "mirror" ? (
        <Settings.LabelColumns>
          {moves && (
            <Row label="Moved">
              {isMoving && <Chip label={percent} width="3.5rem" />}

              <Chip label={getCountLabel(moves.movedCount, "file")} width="7.5rem" />

              {isMoving ? (
                <Chip
                  label={Fmt.bytes(moves.copiedBytes)}
                  denominator={Fmt.bytes(moves.totalBytes)}
                />
              ) : (
                <Chip label={Fmt.bytes(moves.movedBytes)} />
              )}

              {isMoving && (
                <Text color={colors.custom.lightGrey} fontSize="0.8em">
                  {`${Fmt.bytes(progress.bytesPerSecond)}/s`}
                </Text>
              )}
            </Row>
          )}

          {moves && (
            <Row label="Left in place">
              <Chip label={Fmt.commas(moves.skippedCount)} width="4.5rem" />
            </Row>
          )}

          <CheckedRow isResults={isResults} progress={progress} />

          <Row label="Copied">
            {!isResults && !isMoving && <Chip label={percent} width="3.5rem" />}

            {isResults ? (
              <Chip label={getCountLabel(progress.copiedCount, "file")} width="7.5rem" />
            ) : (
              <Chip
                label={Fmt.commas(progress.copiedCount)}
                denominator={Fmt.commas(progress.copyCount)}
              />
            )}

            {isResults ? (
              <Chip label={Fmt.bytes(progress.copiedBytes)} />
            ) : (
              <Chip
                label={Fmt.bytes(progress.copiedBytes)}
                denominator={Fmt.bytes(progress.copyBytes)}
              />
            )}

            {!isResults && !isMoving && (
              <Text color={colors.custom.lightGrey} fontSize="0.8em">
                {`${Fmt.bytes(progress.bytesPerSecond)}/s`}
              </Text>
            )}
          </Row>

          <Row label="Removed">
            <Chip label={Fmt.commas(progress.removedCount)} width="4.5rem" />
          </Row>
        </Settings.LabelColumns>
      ) : progress.kind === "relocation" ? (
        <Settings.LabelColumns>
          {(progress.phase === "comparing" || progress.folderCount > 0) && (
            <CheckedRow progress={progress} />
          )}

          <Row label="Moved">
            <Chip label={percent} width="3.5rem" />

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

      <Text color={colors.custom.lightGrey} fontSize="0.8em">
        {formatStorageProgressTimes(progress, isResults)}
      </Text>
    </View>
  );
});
