import { Dispatch, SetStateAction, useState } from "react";
import { Button, Comp, Dropdown, Modal, NumInput, Text } from "medior/components";
import { colors } from "medior/utils/client";

export type MediaProgramNumbering = { mode: "count" | "names"; value: number };

const MODE_OPTIONS = [
  { label: "Count Up", value: "count" },
  { label: "From File Names", value: "names" },
];

export interface MediaProgramNumberModalProps {
  /** Shown while the first number is below 1, such as "Episode numbers start at 1." */
  firstError: string;
  /** The first number's field label, such as "First Episode". */
  firstLabel: string;
  firstNumber: number;
  /** What saving the numbering does, shown under the fields. */
  getSummary: (numbering: MediaProgramNumbering) => string;
  /** Resolves to whether the items were numbered, which closes the modal. */
  onSave: (numbering: MediaProgramNumbering) => Promise<boolean>;
  setVisible: Dispatch<SetStateAction<boolean>>;
  title: string;
}

/**
 * Numbers the selected items, such as a season's episodes or a collection's files, up from a first number, or by the numbers their file names give less an offset, which handles gaps at once.
 */
export const MediaProgramNumberModal = Comp(
  ({
    firstError,
    firstLabel,
    firstNumber,
    getSummary,
    onSave,
    setVisible,
    title,
  }: MediaProgramNumberModalProps) => {
    const [isSaving, setIsSaving] = useState(false);
    const [mode, setMode] = useState<MediaProgramNumbering["mode"]>("count");
    const [offset, setOffset] = useState(0);
    const [startNumber, setStartNumber] = useState(firstNumber);

    const isNames = mode === "names";
    const value = isNames ? offset : startNumber;
    const hasError = !Number.isSafeInteger(value) || value < (isNames ? 0 : 1);

    const handleClose = () => {
      if (!isSaving) setVisible(false);
    };

    const handleMode = (option: string) => setMode(option as MediaProgramNumbering["mode"]);

    const handleSave = async () => {
      setIsSaving(true);

      try {
        if (await onSave({ mode, value })) setVisible(false);
      } finally {
        setIsSaving(false);
      }
    };

    return (
      <Modal.Container isLoading={isSaving} onClose={handleClose} height="auto" width="25rem">
        <Modal.Header>
          <Text preset="title">{title}</Text>
        </Modal.Header>

        <Modal.Content spacing="0.5rem">
          <Dropdown header="Numbering" options={MODE_OPTIONS} value={mode} setValue={handleMode} />

          {isNames ? (
            <NumInput
              header="Subtract From File Names"
              value={offset}
              setValue={setOffset}
              minValue={0}
              error={hasError}
              textAlign="center"
            />
          ) : (
            <NumInput
              header={firstLabel}
              value={startNumber}
              setValue={setStartNumber}
              minValue={1}
              error={hasError}
              autoFocus
              textAlign="center"
            />
          )}

          <Text color={colors.custom.lightGrey} whiteSpace="normal">
            {hasError
              ? isNames
                ? "The amount to subtract can't be negative."
                : firstError
              : getSummary({ mode, value })}
          </Text>
        </Modal.Content>

        <Modal.Footer>
          <Button text="Cancel" icon="Close" onClick={handleClose} disabled={isSaving} />

          <Button
            text="Save"
            icon="Save"
            onClick={handleSave}
            disabled={isSaving || hasError}
            color={colors.custom.blue}
          />
        </Modal.Footer>
      </Modal.Container>
    );
  },
);
