import { Chip, Text } from "medior/components";
import { colors } from "medior/utils/client";
import {
  Fmt,
  getCountLabel,
  StorageMirrorProgress,
  StorageRelocationProgress,
} from "medior/utils/common";
import { Row } from "./row";

interface CheckedRowProps {
  isResults?: boolean;
  progress: Pick<
    StorageMirrorProgress | StorageRelocationProgress,
    "checkedCount" | "checkedPerSecond" | "folderCount"
  >;
}

export const CheckedRow = ({ isResults, progress }: CheckedRowProps) => (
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
