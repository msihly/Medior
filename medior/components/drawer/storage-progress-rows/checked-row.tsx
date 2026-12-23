import { Chip, Text } from "medior/components";
import { colors } from "medior/utils/client";
import {
  Fmt,
  getCountLabel,
  StorageBackupProgress,
  StorageMirrorProgress,
  StorageRelocationProgress,
} from "medior/utils/common";
import { Row } from "./row";

interface CheckedRowProps {
  bytesPerSecond?: number;
  isResults?: boolean;
  progress: Pick<
    StorageBackupProgress | StorageMirrorProgress | StorageRelocationProgress,
    "checkedCount" | "checkedPerSecond" | "folderCount"
  >;
}

export const CheckedRow = ({ bytesPerSecond, isResults, progress }: CheckedRowProps) => (
  <Row label="Checked">
    <Chip
      label={[
        progress.folderCount > 0 ? getCountLabel(progress.folderCount, "folder") : null,
        getCountLabel(progress.checkedCount, "file"),
      ]
        .filter(Boolean)
        .join(" · ")}
    />

    {!isResults && (
      <Text color={colors.custom.lightGrey} fontSize="0.8em">
        {[
          `${Fmt.commas(Math.round(progress.checkedPerSecond))} files/s`,
          bytesPerSecond !== undefined ? `${Fmt.bytes(bytesPerSecond)}/s` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </Text>
    )}
  </Row>
);
