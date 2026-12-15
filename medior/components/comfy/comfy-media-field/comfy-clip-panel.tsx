import { useRef } from "react";
import {
  Button,
  Card,
  Chip,
  Comp,
  Icon,
  IconButton,
  Input,
  Settings,
  Text,
  View,
} from "medior/components";
import { getComfyClipError, getComfyClipTimes, toComfyClipTime, useStores } from "medior/store";
import { colors, makeClasses, toast } from "medior/utils/client";
import { CONSTANTS, MomoEditorField } from "medior/utils/common";
import { ComfyClipPlayer } from "../comfy-clip-player";

const CLIP_DECIMALS = 2;

const formatSeconds = (seconds: number) =>
  `${Number.isFinite(seconds) ? seconds.toFixed(CLIP_DECIMALS) : "—"} s`;

export interface ComfyClipPanelProps {
  field: MomoEditorField;
}

export const ComfyClipPanel = Comp(({ field }: ComfyClipPanelProps) => {
  const stores = useStores();
  const editor = stores.comfy.editor;

  const { css } = useClasses(null);

  const videoRef = useRef<HTMLVideoElement>(null);

  const draft = editor.clipDrafts[field.id];
  const source = draft.source;
  const error = getComfyClipError(draft);
  const times = getComfyClipTimes(draft);
  const isEndInvalid = !Number.isFinite(times.end);
  const isStartInvalid = !Number.isFinite(times.start);
  const isSending = !!editor.sends[field.id]?.isSending;
  const isBusy = isSending || draft.isOpening;
  const length = times.end - times.start;
  const caps = error ? [] : editor.getClipDurationCaps(length);

  const handleCancel = () => editor.setClipDraft(field.id, null);

  const handleOpen = async () => {
    const res = await editor.openClipSource(field.id);
    if (!res.success) toast.error(res.error);
  };

  const handlePath = (path: string) => editor.setClipPath(field.id, path);

  const handleResetCrop = () => editor.updateClipDraft(field.id, { crop: null });

  const handleSend = async () => {
    const res = await editor.sendClip({ fieldId: field.id });
    if (!res.success) toast.error(res.error);
  };

  const handleUseAsIs = async () => {
    const res = await editor.sendClip({ fieldId: field.id, isAsIs: true });
    if (!res.success) toast.error(res.error);
  };

  const handleSetEnd = () =>
    editor.updateClipDraft(field.id, { end: toComfyClipTime(videoRef.current.currentTime) });

  const handleSetStart = () =>
    editor.updateClipDraft(field.id, { start: toComfyClipTime(videoRef.current.currentTime) });

  return (
    <Card column spacing="0.5rem" padding={{ all: "0.3rem" }} bgColor={colors.foregroundCard}>
      <Text bold>{`Clip From File · ${field.media_label ?? field.label}`}</Text>

      {source && !isSending ? (
        <ComfyClipPlayer fieldId={field.id} videoRef={videoRef} />
      ) : (
        <View column justify="center" align="center" className={css.clipVideo}>
          <Icon name="Movie" color={colors.custom.grey} size="2rem" />
        </View>
      )}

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

          {draft.crop && (
            <>
              <Chip label={`Crop ${draft.crop.width} × ${draft.crop.height}`} />

              <IconButton
                name="CropFree"
                tooltip="Reset Crop"
                onClick={handleResetCrop}
                disabled={isSending}
                padding={{ all: "0.2rem" }}
                iconProps={{ size: "1.1rem" }}
              />
            </>
          )}
        </View>
      ) : null}

      <View row align="center" spacing="1.5rem">
        <Settings.Field label="Start">
          <Input
            value={draft.start}
            setValue={(start) => editor.updateClipDraft(field.id, { start })}
            disabled={isSending}
            error={isStartInvalid || (!!error && !isEndInvalid)}
            adornment="hmsz"
            dense
            flex="none"
            width="10rem"
          />

          <IconButton
            name="FirstPage"
            tooltip="Set to Player Time"
            onClick={handleSetStart}
            disabled={isBusy || !source}
          />
        </Settings.Field>

        <Settings.Field label="End">
          <Input
            value={draft.end}
            setValue={(end) => editor.updateClipDraft(field.id, { end })}
            disabled={isSending}
            error={isEndInvalid || (!!error && !isStartInvalid)}
            adornment="hmsz"
            dense
            flex="none"
            width="10rem"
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
          {`A ${formatSeconds(length)} clip at 24 fps${draft.crop ? `, cropped to ${draft.crop.width} × ${draft.crop.height},` : ""} that sets Duration to its length.`}
        </Text>
      )}

      <View row justify="flex-end" spacing="0.5rem">
        <Button text="Cancel" icon="Close" onClick={handleCancel} disabled={isSending} dense />

        {!!draft.fileId && (
          <Button
            text="Use As Is"
            icon="Check"
            tooltip={draft.crop ? "Reset the crop to use the video uncut" : undefined}
            onClick={handleUseAsIs}
            disabled={isSending || !!draft.crop}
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
    </Card>
  );
});

const useClasses = makeClasses({
  clipVideo: {
    flexShrink: 0,
    width: "100%",
    maxHeight: "60vh",
    aspectRatio: "16 / 9",
    marginBottom: CONSTANTS.CAROUSEL.VIDEO.CONTROLS_HEIGHT,
    borderRadius: "0.3rem",
    backgroundColor: colors.background,
  },
});
