import { useState } from "react";
import Color from "color";
import {
  Checkbox,
  Comp,
  CropRect,
  FileBase,
  Icon,
  IconButton,
  ImageCrop,
  Text,
  TooltipWrapper,
  View,
} from "medior/components";
import { FILE_CARD_DRAG_TYPE, isFileCardDrag } from "medior/components/files/hooks";
import { makeComfyClipDraft, useStores } from "medior/store";
import { colors, CssColor, makeClasses, toast } from "medior/utils/client";
import { getComfyEnabledField, MomoEditorField } from "medior/utils/common";
import { getIsAnimated } from "medior/utils/server";
import { NotInMediorIcon } from "../comfy-job-media";
import { useComfyFile } from "../hooks";
import { openComfyFile, openLinkedFile, parseComfyInputValue } from "../utils";

const MEDIA_KIND_ICONS = { audio: "Audiotrack", image: "Image", video: "Movie" } as const;

export interface ComfyMediaSlotProps {
  fields: MomoEditorField[];
}

export const ComfyMediaSlot = Comp(({ fields }: ComfyMediaSlotProps) => {
  const stores = useStores();
  const editor = stores.comfy.editor;

  const [cropTarget, setCropTarget] = useState<{ expectedHash: string; fileId: string }>(null);
  const [isCropSaving, setIsCropSaving] = useState(false);
  const [isDropTarget, setIsDropTarget] = useState(false);

  const field = fields.find(({ kind }) => kind === "media");
  const enabled = getComfyEnabledField(editor.editor.fields, field);
  const file = editor.getLinkedFile(field.id);
  const draft = editor.clipDrafts[field.id];
  const send = editor.sends[field.id];
  const isDisabled = editor.isSaving || editor.isStale || !!send?.isSending;
  const isEnabled = !enabled || editor.values[enabled.id] !== false;
  const canCrop = field.media_kind === "image" && !!file && !getIsAnimated(file.ext);
  const value = String(editor.values[field.id] ?? "");
  const comfyMedia =
    !file && value && !editor.editor.released?.includes(value) ? parseComfyInputValue(value) : null;
  const label = field.media_label ?? field.label;

  const isChanged =
    fields.some((item) => String(editor.values[item.id]) !== String(item.value)) ||
    editor.inputs[field.id]?.fileId !== editor.savedInputs[field.id]?.fileId;

  const { css, cx } = useClasses({
    borderColor: isDropTarget
      ? colors.custom.blue
      : isChanged
        ? colors.custom.purple
        : colors.border,
    isEnabled,
  });

  const comfyFile = useComfyFile({
    isWanted: !!comfyMedia,
    jobId: editor.jobId,
    media: comfyMedia,
    version: editor.editor.revision,
  });

  const handleClear = () => editor.clearInput(field);

  const handleClipFromFile = () => editor.setClipDraft(field.id, makeComfyClipDraft({ path: "" }));

  const handleCloseCrop = () => setCropTarget(null);

  const handleCropCopy = async (crop: CropRect) => {
    setIsCropSaving(true);
    const res = await editor.cropInput({ ...cropTarget, crop, field });
    setIsCropSaving(false);

    return res;
  };

  const handleDragLeave = () => setIsDropTarget(false);

  const handleDragOver = (event: React.DragEvent) => {
    if (isDisabled || !isFileCardDrag(event)) return;

    event.preventDefault();
    setIsDropTarget(true);
  };

  const handleDrop = async (event: React.DragEvent) => {
    setIsDropTarget(false);

    const fileId = event.dataTransfer.getData(FILE_CARD_DRAG_TYPE);
    if (isDisabled || !fileId) return;

    event.preventDefault();
    event.stopPropagation();

    const res = await editor.assignFile({ field, fileId });
    if (!res.success) toast.error(res.error);
  };

  const handleEnabled = (checked: boolean) => editor.setValue(enabled, checked);

  const handleOpen = () => {
    if (file) openLinkedFile(file);
    else if (comfyMedia)
      openComfyFile({ jobId: editor.jobId, media: comfyMedia, version: editor.editor.revision });
  };

  const handleOpenCrop = () => setCropTarget({ expectedHash: file.hash, fileId: file.id });

  const handleStop = async () => {
    const res = await editor.stopSend(field.id);
    if (!res.success) toast.error(res.error);
  };

  return (
    <>
      <View
        position="relative"
        onDoubleClick={handleOpen}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        className={css.tile}
      >
        {file ? (
          <FileBase.Image
            thumb={file.thumb}
            fileId={file.id}
            title={file.originalName}
            fit="cover"
            draggable={false}
            className={css.media}
          />
        ) : comfyFile.path && field.media_kind === "image" ? (
          <View
            component="img"
            src={comfyFile.path}
            alt={label}
            draggable={false}
            className={css.media}
          />
        ) : comfyFile.path && field.media_kind === "video" ? (
          <View
            component="video"
            src={comfyFile.path}
            muted
            preload="metadata"
            className={css.media}
          />
        ) : (
          <View column justify="center" align="center" className={css.media}>
            <Icon
              name={MEDIA_KIND_ICONS[field.media_kind] ?? "InsertDriveFile"}
              color={colors.custom.grey}
              size="2rem"
            />
          </View>
        )}

        {(draft || send?.isSending) && (
          <View row align="center" justify="center" className={css.overlay}>
            <Text preset="sub-text" fontSize="0.85em">
              {send?.isSending
                ? send.isCutting
                  ? "Cutting and importing the clip…"
                  : "Sending…"
                : "Choose the clip below"}
            </Text>
          </View>
        )}

        <View row align="center" justify="space-between" className={cx(css.bar, css.topBar)}>
          <Text bold fontSize="0.9em" flex={1} minWidth={0}>
            {label}
          </Text>

          {enabled && (
            <TooltipWrapper tooltip={isEnabled ? "Enabled" : "Disabled"}>
              <View flex="none">
                <Checkbox
                  checked={isEnabled}
                  setChecked={handleEnabled}
                  disabled={isDisabled}
                  padding={{ all: "0.1rem" }}
                  flex="none"
                  width="auto"
                />
              </View>
            </TooltipWrapper>
          )}
        </View>

        <View
          row
          align="center"
          justify="space-between"
          spacing="0.2rem"
          className={cx(css.bar, css.bottomBar)}
        >
          {comfyMedia && <NotInMediorIcon />}

          <Text
            preset="sub-text"
            fontSize="0.8em"
            flex={1}
            minWidth={0}
            color={send?.error ? colors.custom.red : undefined}
            tooltip={send?.error || file?.originalName || value || undefined}
            tooltipProps={{ flexShrink: 1, viewProps: { flex: 1, minWidth: 0 } }}
          >
            {send?.error ? "Couldn't send the file" : (file?.originalName ?? (value || "No file"))}
          </Text>

          <View row flex="none">
            {field.media_kind === "video" && (
              <IconButton
                name="ContentCut"
                tooltip="Clip From File"
                onClick={handleClipFromFile}
                disabled={isDisabled || !!draft}
                padding={{ all: "0.2rem" }}
                iconProps={{ size: "1.1rem" }}
              />
            )}

            {canCrop && (
              <IconButton
                name="Crop"
                tooltip="Crop Image"
                onClick={handleOpenCrop}
                disabled={isDisabled}
                padding={{ all: "0.2rem" }}
                iconProps={{ size: "1.1rem" }}
              />
            )}

            {send?.isSending ? (
              <IconButton
                name="Close"
                tooltip="Stop Sending"
                onClick={handleStop}
                padding={{ all: "0.2rem" }}
                iconProps={{ size: "1.1rem" }}
              />
            ) : (
              <IconButton
                name="Clear"
                tooltip="Clear Input"
                onClick={handleClear}
                disabled={isDisabled || (!editor.inputs[field.id] && !draft && !isEnabled)}
                padding={{ all: "0.2rem" }}
                iconProps={{ size: "1.1rem" }}
              />
            )}
          </View>
        </View>
      </View>

      {cropTarget && (
        <ImageCrop
          {...cropTarget}
          isSaving={isCropSaving}
          onClose={handleCloseCrop}
          onSaveCopy={handleCropCopy}
        />
      )}
    </>
  );
});

interface ClassesProps {
  borderColor: CssColor;
  isEnabled: boolean;
}

const useClasses = makeClasses((props: ClassesProps) => ({
  media: {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    opacity: props.isEnabled ? 1 : 0.4,
  },
  overlay: {
    position: "absolute",
    inset: 0,
    backgroundColor: colors.overlay,
  },
  tile: {
    cursor: "pointer",
    height: "11rem",
    borderRadius: "0.3rem",
    border: `1px solid ${props.borderColor}`,
    backgroundColor: colors.background,
    overflow: "hidden",
  },
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    height: "1.6rem",
    padding: "0 0.3rem",
    backgroundColor: Color(colors.foreground).fade(0.15).string(),
  },
  topBar: {
    top: 0,
  },
  bottomBar: {
    bottom: 0,
  },
}));
