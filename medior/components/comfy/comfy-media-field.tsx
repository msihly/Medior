import { useRef, useState } from "react";
import Color from "color";
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Comp,
  FileBase,
  Icon,
  IconButton,
  Input,
  Settings,
  Text,
  TooltipWrapper,
  View,
} from "medior/components";
import { FILE_CARD_DRAG_TYPE } from "medior/components/files/hooks";
import {
  getComfyClipError,
  getComfyEnabledField,
  makeComfyClipDraft,
  useStores,
} from "medior/store";
import { colors, CssColor, makeClasses, toast } from "medior/utils/client";
import { MomoEditorField } from "medior/utils/common";
import { ComfyNumberInput } from "./comfy-editor-field";
import { NotInMediorIcon } from "./comfy-job-media";
import { useComfyFile } from "./hooks";
import { openComfyFile, openLinkedFile, parseComfyInputValue } from "./utils";

/** Clip times take hundredths of a second, as their lengths show. */
const CLIP_DECIMALS = 2;

const formatSeconds = (seconds: number) =>
  `${Number.isFinite(seconds) ? seconds.toFixed(CLIP_DECIMALS) : "—"} s`;

/** Whether a drag holds a file card dragged within the app, the only drag an input takes. */
const isCardDrag = (event: React.DragEvent) =>
  event.dataTransfer.types.includes(FILE_CARD_DRAG_TYPE);

const MEDIA_KIND_ICONS = { audio: "Audiotrack", image: "Image", video: "Movie" } as const;

export interface ComfyMediaSlotProps {
  /** The media source's fields, which share its node. */
  fields: MomoEditorField[];
}

/**
 * A media input as a tile, titled by its node's title: its preview, with its title and Enabled toggle on a bar over the top and its file and actions on a bar over the bottom.
 * The file is a Medior file dropped from a file card, or the file ComfyUI's input folder holds, marked as not in Medior; a double-click opens it.
 * A video, dropped from Medior or any video file through Clip From File, waits for its clip's times below the tiles.
 */
export const ComfyMediaSlot = Comp(({ fields }: ComfyMediaSlotProps) => {
  const stores = useStores();
  const editor = stores.comfy.editor;

  const [isDropTarget, setIsDropTarget] = useState(false);

  const field = fields.find(({ kind }) => kind === "media");
  const enabled = getComfyEnabledField(editor.editor.fields, field);
  const file = editor.getLinkedFile(field.id);
  const draft = editor.clipDrafts[field.id];
  const send = editor.sends[field.id];
  const isDisabled = editor.isSaving || editor.isStale || !!send?.isSending;
  const isEnabled = !enabled || editor.values[enabled.id] !== false;
  const value = String(editor.values[field.id] ?? "");
  // A file momo-minimax deleted for Medior is an empty placeholder, so it's never downloaded.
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

  const handleDragLeave = () => setIsDropTarget(false);

  const handleDragOver = (event: React.DragEvent) => {
    if (isDisabled || !isCardDrag(event)) return;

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

  const handleStop = async () => {
    const res = await editor.stopSend(field.id);
    if (!res.success) toast.error(res.error);
  };

  return (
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
  );
});

export interface ComfyClipPanelProps {
  field: MomoEditorField;
}

/**
 * Clip From File for an input: opens a Medior video or any video on this machine by its path, previews it, and cuts the part between the times typed or taken from the player.
 * ComfyUI writes the clip at 24 frames per second, and Medior imports it at once as the file the input takes.
 * A clip a job already takes can also be used as it is.
 */
export const ComfyClipPanel = Comp(({ field }: ComfyClipPanelProps) => {
  const stores = useStores();
  const editor = stores.comfy.editor;

  const { css } = useClasses({ borderColor: colors.border, isEnabled: true });

  const videoRef = useRef<HTMLVideoElement>(null);

  const draft = editor.clipDrafts[field.id];
  const source = draft.source;
  const error = getComfyClipError(draft);
  const isClip = !!editor.getDraftFile(field.id)?.isClip;
  const isSending = !!editor.sends[field.id]?.isSending;
  const isBusy = isSending || draft.isOpening;
  const length = draft.end - draft.start;
  const caps = error ? [] : editor.getClipDurationCaps(length);

  const handleCancel = () => editor.setClipDraft(field.id, null);

  const handleOpen = async () => {
    const res = await editor.openClipSource(field.id);
    if (!res.success) toast.error(res.error);
  };

  const handlePath = (path: string) => editor.setClipPath(field.id, path);

  const handleSend = async () => {
    const res = await editor.sendClip({ fieldId: field.id });
    if (!res.success) toast.error(res.error);
  };

  const handleUseAsIs = async () => {
    const res = await editor.sendClip({ fieldId: field.id, isAsIs: true });
    if (!res.success) toast.error(res.error);
  };

  const handleSetEnd = () =>
    editor.updateClipDraft(field.id, { end: videoRef.current.currentTime });

  const handleSetStart = () =>
    editor.updateClipDraft(field.id, { start: videoRef.current.currentTime });

  return (
    <Card row spacing="0.5rem" padding={{ all: "0.3rem" }} bgColor={colors.foregroundCard}>
      {/* Loaded like the carousel's videos, so the player shows the video's own first frame, and unloaded while ffmpeg reads the same drive. */}
      {source && !isSending ? (
        <View
          component="video"
          ref={videoRef}
          src={draft.path}
          controls
          preload="auto"
          className={css.clipVideo}
        />
      ) : (
        <View column justify="center" align="center" className={css.clipVideo}>
          <Icon name="Movie" color={colors.custom.grey} size="2rem" />
        </View>
      )}

      <View column flex={1} minWidth={0} spacing="0.5rem">
        <Text bold>{`Clip From File · ${field.media_label ?? field.label}`}</Text>

        <View row align="center" spacing="0.5rem">
          <View flex={1} minWidth={0}>
            <Settings.Field label="File" wide>
              <Input
                value={draft.path}
                setValue={handlePath}
                onEnter={handleOpen}
                placeholder="Video path"
                disabled={isBusy}
                dense
              />
            </Settings.Field>
          </View>

          <Button
            text={draft.isOpening ? "Opening…" : "Open"}
            icon="FolderOpen"
            onClick={handleOpen}
            disabled={isBusy || !draft.path.trim()}
            dense
          />
        </View>

        {draft.sourceError ? (
          <Text color={colors.custom.red} whiteSpace="normal">
            {draft.sourceError}
          </Text>
        ) : source ? (
          <View row align="center" spacing="0.3rem">
            <Chip label={`${source.width} × ${source.height}`} />

            <Chip label={source.fps ? `${source.fps.toFixed(2)} fps` : "Unknown fps"} />

            <Chip
              label={source.duration == null ? "Unknown length" : formatSeconds(source.duration)}
            />

            <Chip label={source.audio ? "Audio" : "No Audio"} />
          </View>
        ) : null}

        <View row align="center" spacing="1.5rem">
          <Settings.Field label="Start (s)">
            <ComfyNumberInput
              value={draft.start}
              setValue={(start) => editor.updateClipDraft(field.id, { start })}
              decimals={CLIP_DECIMALS}
              isSigned={false}
              disabled={isSending}
              flex="none"
              width="6rem"
            />

            <IconButton
              name="FirstPage"
              tooltip="Set to Player Time"
              onClick={handleSetStart}
              disabled={isBusy || !source}
            />
          </Settings.Field>

          <Settings.Field label="End (s)">
            <ComfyNumberInput
              value={draft.end}
              setValue={(end) => editor.updateClipDraft(field.id, { end })}
              decimals={CLIP_DECIMALS}
              isSigned={false}
              disabled={isSending}
              flex="none"
              width="6rem"
            />

            <IconButton
              name="LastPage"
              tooltip="Set to Player Time"
              onClick={handleSetEnd}
              disabled={isBusy || !source}
            />
          </Settings.Field>
        </View>

        {caps.map((cap) => (
          <Settings.Warning key={cap.id} text={`${cap.label} is capped at ${cap.max} s.`} />
        ))}

        {error ? (
          <Text color={colors.custom.red} whiteSpace="normal">
            {error}
          </Text>
        ) : (
          <Text preset="sub-text" fontSize="0.9em" whiteSpace="normal">
            {`A ${formatSeconds(length)} clip at 24 fps that sets Duration to its length.`}
          </Text>
        )}

        <View row justify="flex-end" spacing="0.5rem">
          <Button text="Cancel" icon="Close" onClick={handleCancel} disabled={isSending} dense />

          {isClip && (
            <Button
              text="Use As Is"
              icon="Check"
              onClick={handleUseAsIs}
              disabled={isSending}
              dense
            />
          )}

          <Button
            text="Create Clip"
            icon="ContentCut"
            tooltip={source ? undefined : "Open the video first"}
            onClick={handleSend}
            disabled={!!error || isBusy || !source}
            color={colors.custom.blue}
            dense
          />
        </View>
      </View>
    </Card>
  );
});

interface ClassesProps {
  /** Purple marks an input with unsaved changes. */
  borderColor: CssColor;
  isEnabled: boolean;
}

const useClasses = makeClasses((props: ClassesProps) => ({
  clipVideo: {
    flexShrink: 0,
    width: "20rem",
    maxHeight: "13.5rem",
    borderRadius: "0.3rem",
    backgroundColor: colors.background,
  },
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
  // The bars lie over the preview's edges, so the tiles keep their previews large in two rows.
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
