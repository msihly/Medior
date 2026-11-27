import { ReactNode } from "react";
import { Chip, Comp, Settings, Text, View } from "medior/components";
import { colors } from "medior/utils/client";
import {
  Fmt,
  formatStorageBalanceStep,
  formatStorageProgressPercent,
  formatStorageProgressTimes,
  StorageMirrorProgress,
  StorageProgress,
  StorageRelocationProgress,
} from "medior/utils/common";

interface CheckedRowProps {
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

/** The folders listed and files compared so far, with how fast files are compared. */
const CheckedRow = ({ progress }: CheckedRowProps) => (
  <Row label="Checked">
    <Chip label={`${Fmt.commas(progress.folderCount)} folders`} width="8.5rem" />

    <Chip label={`${Fmt.commas(progress.checkedCount)} files`} width="7.5rem" />

    <Text color={colors.custom.lightGrey} fontSize="0.8em">
      {`${Fmt.commas(Math.round(progress.checkedPerSecond))} files/s`}
    </Text>
  </Row>
);

/** A storage operation's progress in fixed rows, so the card keeps its height as the numbers change. */
export const StorageProgressRows = Comp(({ progress }: { progress: StorageProgress }) => {
  const percent = formatStorageProgressPercent(progress);

  return (
    <View column spacing="0.3rem">
      {progress.kind === "balance" && (
        <Text color={colors.custom.lightGrey} fontSize="0.8em">
          {formatStorageBalanceStep(progress)}
        </Text>
      )}

      {progress.kind === "mirror" ? (
        <Settings.LabelColumns>
          <CheckedRow progress={progress} />

          <Row label="Copied">
            <Chip label={percent} width="3.5rem" />

            <Chip
              label={Fmt.commas(progress.copiedCount)}
              denominator={Fmt.commas(progress.copyCount)}
            />

            <Chip
              label={Fmt.bytes(progress.copiedBytes)}
              denominator={Fmt.bytes(progress.copyBytes)}
            />

            <Text color={colors.custom.lightGrey} fontSize="0.8em">
              {`${Fmt.bytes(progress.bytesPerSecond)}/s`}
            </Text>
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
      ) : (
        <Settings.LabelColumns>
          <Row label="Moved">
            <Chip label={percent} width="3.5rem" />

            <Chip label={`${Fmt.commas(progress.movedCount)} files`} width="7.5rem" />

            <Chip
              label={Fmt.bytes(progress.copiedBytes)}
              denominator={Fmt.bytes(progress.totalBytes)}
            />

            <Text color={colors.custom.lightGrey} fontSize="0.8em">
              {`${Fmt.bytes(progress.bytesPerSecond)}/s`}
            </Text>
          </Row>

          <Row label="Left in place">
            <Chip label={Fmt.commas(progress.skippedCount)} width="4.5rem" />
          </Row>
        </Settings.LabelColumns>
      )}

      <Text color={colors.custom.lightGrey} fontSize="0.8em">
        {formatStorageProgressTimes(progress)}
      </Text>
    </View>
  );
});
