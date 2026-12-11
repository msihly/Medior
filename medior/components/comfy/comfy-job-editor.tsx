import { useState } from "react";
import {
  Button,
  Card,
  Comp,
  ConfirmModal,
  Dropdown,
  IconButton,
  Input,
  Modal,
  SEARCH_HEADER_PROPS,
  Settings,
  Text,
  UniformList,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, makeClasses, toast } from "medior/utils/client";
import { chunkArray, MomoSeedMode } from "medior/utils/common";
import { ComfyCharacterPresets } from "./comfy-character-presets";
import { ComfyEditorFieldRow, ComfyLoraSlot, ComfyModeToggle } from "./comfy-editor-field";
import { ComfyFileSearch } from "./comfy-file-search";
import { ComfyValueChip } from "./comfy-job-card";
import { ComfyClipPanel, ComfyMediaSlot } from "./comfy-media-field";
import {
  COMFY_PHASE_LABELS,
  COMFY_SEED_MODE_OPTIONS,
  formatDateTime,
  getDraftCountChips,
  getEditorSections,
  showSplitResult,
} from "./utils";

/** LoRA slots that share a line. */
const LORAS_PER_ROW = 3;

/** A value shortened to fit a line of the restore summary, as the Manager shortens it. */
const shortValue = (value: boolean | number | string | null) => {
  const text = value === null || value === undefined || value === "" ? "—" : String(value);
  return text.length > 120 ? `${text.slice(0, 117)}…` : text;
};

/**
 * The job's saved inputs and the Medior file search its media inputs are chosen from, each taking half the window, saved as a new revision of the job.
 * The settings run from the prompt, parameters, and media inputs to the modes, LoRAs, models, and the rest; jobs run only from the ComfyUI tab's own controls.
 */
export const ComfyJobEditor = Comp(() => {
  const stores = useStores();
  const store = stores.comfy;
  const editor = store.editor;

  const { css } = useClasses(null);

  const [isDiscardOpen, setIsDiscardOpen] = useState(false);

  const job = editor.editor;
  const sections = job ? getEditorSections(job.fields, store.getMediaOrder(job.kind)) : null;
  const prompt = sections?.texts.find(({ input }) => input === "prompt");
  const otherTexts = sections?.texts.filter((field) => field !== prompt) ?? [];
  const seed = sections?.parameters.find(({ field }) => field.kind === "seed");
  const otherParameters = sections?.parameters.filter((parameter) => parameter !== seed) ?? [];
  const models = [
    ...(sections?.models ?? []),
    ...(sections?.additionalModels ?? []).map((field) => ({ field, label: undefined })),
  ];
  const saveReason = editor.saveBlockReason;
  const isBusy = editor.isLoading || editor.isSaving;
  const isSaveable = editor.isDirty || editor.isNew;
  const revisionOptions = (job?.revisions ?? []).map((revision) => ({
    label: `r${revision.revision} · ${revision.finalized ? "Finalized · " : ""}${revision.reason} · ${formatDateTime(revision.saved_at)}`,
    value: String(revision.revision),
  }));

  const close = async () => {
    const res = await editor.close();
    if (!res.success) toast.error(res.error);
  };

  const handleClose = () => {
    if (isBusy) return;

    if (isSaveable && store.withConfirmations) setIsDiscardOpen(true);
    else close();
  };

  const handleDiscard = async () => {
    await close();
    return true;
  };

  const handleReload = async () => {
    const res = await editor.open({ jobId: editor.jobId });
    if (!res.success) toast.error(res.error);
  };

  const handleRestoreRevision = async (value: string) => {
    const res = await editor.loadRestoreChanges(value ? +value : null);
    if (!res.success) toast.error(res.error);
  };

  /** A restore that brought phases back without their results says which, and whether a phase's file or the videos are gone. */
  const handleRestore = async () => {
    const res = await editor.restore();
    if (!res.success) throw new Error(res.error);

    const { leftOutPhases } = res.data;
    const filePhases = leftOutPhases.filter((phase) => phase !== "finalize");
    const list = new Intl.ListFormat("en", { type: "conjunction" });
    const reasons = [
      ...(filePhases.length ? [`its ${COMFY_PHASE_LABELS[filePhases[0]]} file is missing`] : []),
      ...(leftOutPhases.includes("finalize") ? ["its outputs are gone"] : []),
    ];

    showSplitResult(
      leftOutPhases.length
        ? `Restored the revision without its ${list.format(leftOutPhases.map((phase) => COMFY_PHASE_LABELS[phase]))}, since ${list.format(reasons)}.`
        : "Restored the revision.",
      res.data,
      leftOutPhases.length > 0,
    );

    return true;
  };

  const handleSave = async () => {
    const res = await editor.save();
    if (!res.success) toast.error(res.error);
    else if (res.data.isCopied)
      showSplitResult("Saved the edits as a new job, keeping the finalized one.", res.data);
    else showSplitResult("Saved the job.", res.data);
  };

  const handleSeedMode = (value: MomoSeedMode) => {
    if (value) editor.setSeedMode(value);
  };

  return (
    <Modal.Container isLoading={isBusy} onClose={handleClose} height="100%" width="100%">
      <Modal.Header>
        <Text preset="title">{editor.isNew ? "New Job" : "Edit Saved Inputs"}</Text>
      </Modal.Header>

      <Modal.Content
        row
        dividers={false}
        overflow="hidden"
        spacing="0.5rem"
        padding={{ all: "0.5rem" }}
      >
        <Card
          flex={1}
          minWidth={0}
          height="100%"
          overflow="hidden auto"
          spacing="0.5rem"
          headerProps={SEARCH_HEADER_PROPS}
          header={
            <View row flex={1} align="center" justify="space-between" spacing="0.5rem">
              <Text preset="title">{"Job Settings"}</Text>

              {editor.draftCount && (
                <View row align="center" spacing="0.3rem">
                  {getDraftCountChips(editor.draftCount).map((chip, index) => (
                    <ComfyValueChip key={index} chip={chip} />
                  ))}
                </View>
              )}
            </View>
          }
        >
          {editor.isStale && (
            <View row align="center" spacing="0.5rem">
              <Settings.Warning text="Reload to edit this job, which changed elsewhere." />

              <Button text="Reload Saved Settings" icon="Refresh" onClick={handleReload} dense />
            </View>
          )}

          {editor.generalWarnings.map((warning, index) => (
            <Settings.Warning key={index} text={warning} />
          ))}

          {sections && (
            <>
              <Settings.LabelColumns>
                <Settings.Group title="Prompt">
                  <UniformList row spacing="1.5rem">
                    <Settings.Field
                      label="Name"
                      labelColor={editor.name !== job.name ? colors.custom.purple : undefined}
                      wide
                    >
                      <Input
                        value={editor.name}
                        setValue={editor.setName}
                        disabled={editor.isStale}
                        dense
                      />
                    </Settings.Field>

                    {otherTexts.map((field) => (
                      <ComfyEditorFieldRow key={field.id} field={field} />
                    ))}
                  </UniformList>

                  {prompt && <ComfyEditorFieldRow field={prompt} />}
                </Settings.Group>
              </Settings.LabelColumns>

              <Settings.LabelColumns>
                <Settings.Group
                  title="Parameters"
                  description="Editing a seed sets the Fixed seed policy."
                >
                  <View row align="center" spacing="1.5rem">
                    {otherParameters.map(({ field, label }) => (
                      <ComfyEditorFieldRow key={field.id} field={field} label={label} />
                    ))}

                    {seed && (
                      <View row align="center" spacing="0.3rem">
                        <ComfyEditorFieldRow field={seed.field} label={seed.label} />

                        <IconButton
                          name="Casino"
                          tooltip="New Seed"
                          onClick={editor.chooseNewSeeds}
                          disabled={editor.isStale}
                        />
                      </View>
                    )}
                  </View>

                  {sections.reference.length > 0 && (
                    <View row align="center" spacing="1.5rem">
                      {sections.reference.map((field) => (
                        <ComfyEditorFieldRow key={field.id} field={field} />
                      ))}
                    </View>
                  )}
                </Settings.Group>
              </Settings.LabelColumns>

              {sections.media.length > 0 && (
                <Settings.LabelColumns>
                  <Settings.Group
                    title="Images & Reference Inputs"
                    description="Drop file cards on the inputs, then save to apply them."
                    rightNode={editor.referenceFields.length > 0 && <ComfyCharacterPresets />}
                  >
                    <View className={css.inputs}>
                      {sections.media.map((fields) => (
                        <ComfyMediaSlot key={fields[0].media_node_id} fields={fields} />
                      ))}
                    </View>

                    {Object.keys(editor.clipDrafts).map((fieldId) => {
                      const field = editor.getField(fieldId);
                      return field ? <ComfyClipPanel key={fieldId} field={field} /> : null;
                    })}
                  </Settings.Group>
                </Settings.LabelColumns>
              )}

              {sections.modes.length > 0 && (
                <Settings.LabelColumns>
                  <Settings.Group title="Modes">
                    <View
                      row
                      align="center"
                      justify="space-between"
                      wrap="wrap"
                      spacing="1rem"
                      className={css.modes}
                    >
                      {sections.modes.map((field) =>
                        field.kind === "boolean" ? (
                          <ComfyModeToggle key={field.id} field={field} />
                        ) : (
                          <ComfyEditorFieldRow key={field.id} field={field} width="10rem" />
                        ),
                      )}
                    </View>
                  </Settings.Group>
                </Settings.LabelColumns>
              )}

              {sections.loras.length > 0 && (
                <Settings.Group title="LoRAs">
                  {chunkArray(sections.loras, LORAS_PER_ROW).map((row, rowIndex) => (
                    <UniformList key={rowIndex} row spacing="1.5rem">
                      {row.map((fields, index) => (
                        <ComfyLoraSlot
                          key={fields[0].id}
                          fields={fields}
                          index={rowIndex * LORAS_PER_ROW + index}
                        />
                      ))}
                    </UniformList>
                  ))}
                </Settings.Group>
              )}

              <View row align="flex-start" spacing="1.5rem" className={css.split}>
                {models.length > 0 && (
                  <View column flex={1} minWidth={0}>
                    <Settings.LabelColumns>
                      <Settings.Group title="Models">
                        {models.map(({ field, label }) => (
                          <ComfyEditorFieldRow key={field.id} field={field} label={label} />
                        ))}
                      </Settings.Group>
                    </Settings.LabelColumns>
                  </View>
                )}

                <View column flex={1} minWidth={0}>
                  <Settings.LabelColumns>
                    <Settings.Group title="Additional Saved Inputs">
                      <Settings.Field
                        label="Seed Policy"
                        labelColor={
                          editor.seedMode !== job.seed_mode ? colors.custom.purple : undefined
                        }
                        description="Applies during Sample."
                        wide
                      >
                        <Dropdown
                          options={COMFY_SEED_MODE_OPTIONS}
                          value={editor.seedMode}
                          setValue={handleSeedMode}
                          disabled={editor.isStale}
                          dense
                        />
                      </Settings.Field>

                      {sections.additional.map((field) => (
                        <ComfyEditorFieldRow key={field.id} field={field} />
                      ))}
                    </Settings.Group>
                  </Settings.LabelColumns>
                </View>
              </View>
            </>
          )}
        </Card>

        <ComfyFileSearch />
      </Modal.Content>

      <Modal.Footer uniformWidth="100%" align="center">
        <Text preset="sub-text" fontSize="0.9em" whiteSpace="normal">
          {editor.impact}
        </Text>

        <View row justify="center" spacing="0.5rem">
          <Button
            text={isSaveable ? "Cancel" : "Close"}
            icon="Close"
            onClick={handleClose}
            disabled={isBusy}
            colorOnHover={isSaveable ? colors.custom.red : undefined}
            width="10rem"
          />

          <Button
            text="Save"
            icon="Save"
            tooltip={saveReason || undefined}
            onClick={handleSave}
            disabled={isBusy || !isSaveable || !!saveReason}
            color={colors.custom.blue}
            width="10rem"
          />
        </View>

        <View row justify="flex-end">
          {revisionOptions.length > 1 && (
            <Dropdown
              options={revisionOptions}
              value={editor.restoreRevision === null ? "" : String(editor.restoreRevision)}
              setValue={handleRestoreRevision}
              placeholder={
                editor.isDirty ? "Save or discard edits to restore" : "Restore a revision"
              }
              disabled={editor.isDirty || editor.isStale}
              width="22rem"
              dense
            />
          )}
        </View>
      </Modal.Footer>

      {isDiscardOpen && (
        <ConfirmModal
          headerText={editor.isNew ? "Discard New Job" : "Discard Edits"}
          subText={editor.isNew ? "Discard the new job?" : "Discard the unsaved edits?"}
          cancelText="Keep Editing"
          confirmText="Discard"
          setVisible={setIsDiscardOpen}
          onConfirm={handleDiscard}
        />
      )}

      {editor.restoreRevision !== null && (
        <ConfirmModal
          headerText={`Restore r${editor.restoreRevision}`}
          subText={`Restore r${editor.restoreRevision}, keeping the current settings in the history?`}
          confirmColor={colors.custom.blue}
          confirmIcon="Restore"
          confirmText="Restore"
          height="auto"
          width="35rem"
          setVisible={() => handleRestoreRevision("")}
          onConfirm={handleRestore}
        >
          {editor.restoreChanges === null ? (
            <Text preset="sub-text" fontSize="0.9em">
              {"Comparing with the current settings…"}
            </Text>
          ) : !editor.restoreChanges.length ? (
            <Text preset="sub-text" fontSize="0.9em">
              {"Same settings as the current revision."}
            </Text>
          ) : (
            <View column spacing="0.3rem" maxHeight="16rem" overflow="auto" width="100%">
              {editor.restoreChanges.map((change) => (
                <Text key={change.label} whiteSpace="normal" fontSize="0.9em">
                  {`${change.label}: ${shortValue(change.current)} → ${shortValue(change.restored)}`}
                </Text>
              ))}
            </View>
          )}
        </ConfirmModal>
      )}
    </Modal.Container>
  );
});

const useClasses = makeClasses({
  inputs: {
    display: "grid",
    gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
    gap: "0.5rem",
  },
  // Modes that don't fit on one line wrap onto the next, keeping the Preset list at its width, with space between the lines.
  modes: {
    rowGap: "0.5rem",
  },
  // The two columns divide from the groups above them as each group does from the one before it.
  split: {
    borderTop: `1px solid ${colors.border}`,
    paddingTop: "0.5rem",
  },
});
