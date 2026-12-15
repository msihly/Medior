import { Dispatch, SetStateAction, useState } from "react";
import { Button, Comp, Dropdown, Modal, NumInput, Text } from "medior/components";
import { colors } from "medior/utils/client";

export type MediaProgramNumbering = { mode: "count" | "names"; value: number };

const MODE_OPTIONS = [
  { label: "Count Up", value: "count" },
  { label: "From File Names", value: "names" },
];

export interface MediaProgramNumberModalProps {
  firstError: string;
  firstLabel: string;
  firstNumber: number;
  getSummary: (numbering: MediaProgramNumbering) => string;
  onSave: (numbering: MediaProgramNumbering) => Promise<boolean>;
  setVisible: Dispatch<SetStateAction<boolean>>;
  title: string;
}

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
