import { ReactNode } from "react";
import { Chip, Comp, Settings, Text, View } from "medior/components";
import { colors } from "medior/utils/client";
import {
  Fmt,
  formatStorageProgressPercent,
  formatStorageProgressTimes,
  formatStorageStep,
  getCountLabel,
  StorageMirrorProgress,
  StorageProgress,
  StorageRelocationProgress,
} from "medior/utils/common";

interface CheckedRowProps {
  /** Whether only the results show, without the speed. */
  isResults?: boolean;
  progress: Pick<
    StorageMirrorProgress | StorageRelocationProgress,
    "checkedCount" | "checkedPerSecond" | "folderCount"
  >;
}

interface RowProps {
  children: ReactNode | ReactNode[];
  label: string;
}

const Row = ({ children, label }: RowProps) => (
  <Settings.Field
    label={label}
    labelColor={colors.custom.lightGrey}
    labelProps={{ fontSize: "0.8em" }}
    spacing="0.5rem"
  >
    {children}
  </Settings.Field>
);

/** The folders listed and files compared so far, with how fast files are compared, leaving out the folders when the pass lists none. */
const CheckedRow = ({ isResults, progress }: CheckedRowProps) => (
  <Row label="Checked">
    {progress.folderCount > 0 && (
      <Chip label={getCountLabel(progress.folderCount, "folder")} width="8.5rem" />
    )}

    <Chip label={getCountLabel(progress.checkedCount, "file")} width="7.5rem" />

    {!isResults && (
      <Text color={colors.custom.lightGrey} fontSize="0.8em">
        {`${Fmt.commas(Math.round(progress.checkedPerSecond))} files/s`}
      </Text>
    )}
  </Row>
);

export interface StorageProgressRowsProps {
  /** Whether the operation has ended, so a storage pass shows only its results. */
  isFinished?: boolean;
  progress: StorageProgress;
}

/**
 * A storage operation's progress in fixed rows, so the card keeps its height as the numbers change.
 * Sync Now and Balance Now show the same rows: the stored files moved and the files left in place, then the mirror's checked, copied, and removed files, with the current step's share done and speed while it runs.
 * A finished storage pass shows what it did and how long it ran, without its step, share done, speed, or time left.
 * Progress of any other kind, such as a stored operation's that no rows describe, shows only its times.
 */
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
