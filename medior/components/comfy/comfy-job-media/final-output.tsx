import { useEffect, useRef, useState } from "react";
import {
  Chip,
  Comp,
  FileBase,
  Icon,
  IconButton,
  TabButton,
  Text,
  TooltipWrapper,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, makeClasses, toast, useLazyLoad } from "medior/utils/client";
import { ComfyJobOutput, MomoMediaReference, MomoSoundtrack } from "medior/utils/common";
import { useComfyFile } from "../hooks";
import { openComfyFile, openLinkedFile } from "../utils";
import { useInputClasses } from "./linked-input";
import { LivePreview, useLivePreviewClasses } from "./live-preview";
import { NotInMediorIcon } from "./not-in-medior-icon";
import { useOutputFrameClasses } from "./pending-output";
import { ComfyJobOutputMediaProps } from "./types";

const SOUNDTRACK_BUTTON_LABELS: Record<MomoSoundtrack, string> = {
  generated: "Generated",
  source: "Source",
};

const SOUNDTRACK_LABELS: Record<MomoSoundtrack, string> = {
  generated: "Generated Audio",
  source: "Source Audio",
};

const isSameFile = (output: ComfyJobOutput, reference: MomoMediaReference) =>
  output.filename === reference.filename &&
  output.subfolder === reference.subfolder &&
  output.folder === reference.type;

export const FinalOutput = Comp(({ job }: ComfyJobOutputMediaProps) => {
  const stores = useStores();
  const store = stores.comfy;
  const library = store.library;

  const { css } = useClasses(null);
  const { css: frameCss } = useOutputFrameClasses(null);
  const { css: inputCss } = useInputClasses(null);
  const { css: mediaCss } = useLivePreviewClasses(null);

  const [isOutputWanted, setIsOutputWanted] = useState(false);

  const frameRef = useRef<HTMLDivElement>(null);

  const isVisible = useLazyLoad(frameRef);

  const link = library.links[job.id];
  const isActive = Object.keys(job.active).length > 0;
  const isEditing = store.editor.isOpen && store.editor.jobId === job.id;

  const getOutput = (reference: MomoMediaReference, kind: ComfyJobOutput["kind"]) =>
    link?.outputs.find((output) => output.kind === kind && isSameFile(output, reference));

  const getIsImporting = (output: ComfyJobOutput) =>
    output ? !["DELETED", "ERROR"].includes(output.status) : !!link?.autoImport;

  const final = job.final_media ? getOutput(job.final_media, "final") : null;
  const finalFile = final?.fileId ? library.files[final.fileId] : null;
  const stitched = job.segment?.stitched ? getOutput(job.segment.stitched, "stitched") : null;
  const stitchedFile = stitched?.fileId ? library.files[stitched.fileId] : null;

  const comfyOutput = useComfyFile({
    isWanted:
      isOutputWanted &&
      !finalFile &&
      job.final_media?.kind === "image" &&
      !job.final_media.released,
    jobId: job.id,
    media: job.final_media,
    version: job.updated_at,
  });

  const isOutputShown = !!finalFile || !!comfyOutput.path;
  const preview = isOutputShown ? null : store.getPreview(job);

  useEffect(() => {
    if (isVisible) setIsOutputWanted(true);
  }, [isVisible]);

  useEffect(() => {
    if (isOutputShown) store.dropPreview(job.id);
  }, [isOutputShown]);

  const handleImport = async () => {
    const res = await store.importOutputs(job);

    if (!res.success) toast.error(res.error);
    else if (res.data.held.length) toast.info(res.data.held.join(" "));
  };

  const handleOpen = () => {
    if (finalFile) openLinkedFile(finalFile);
    else openComfyFile({ jobId: job.id, media: job.final_media, version: job.updated_at });
  };

  const handleSoundtrack = async (track: MomoSoundtrack) => {
    if (track === job.soundtrack?.track) return;

    const res = await store.swapSoundtrack({ job, track });
    if (!res.success) toast.error(res.error);
  };

  return (
    <View column spacing="0.3rem">
      <View
        ref={frameRef}
        column
        justify="center"
        align="center"
        position="relative"
        className={frameCss.frame}
      >
        {!job.final_media ? (
          <Text preset="sub-text" fontSize="0.9em">
            {"The job has no viewable output."}
          </Text>
        ) : finalFile ? (
          <View position="relative" onClick={handleOpen} className={css.thumbnail}>
            <FileBase.Image
              thumb={finalFile.thumb}
              fileId={finalFile.id}
              title={finalFile.originalName}
              draggable={false}
              className={mediaCss.media}
            />

            {job.final_media.kind === "video" && (
              <Icon name="PlayArrow" color={colors.custom.white} className={inputCss.videoMark} />
            )}
          </View>
        ) : comfyOutput.path ? (
          <View
            component="img"
            src={comfyOutput.path}
            alt="Final Output"
            className={mediaCss.media}
          />
        ) : comfyOutput.error ? (
          <Text color={colors.custom.red} whiteSpace="normal" textAlign="center">
            {comfyOutput.error}
          </Text>
        ) : preview ? (
          <LivePreview jobId={job.id} preview={preview} />
        ) : job.final_media.released ? (
          <Text preset="sub-text" fontSize="0.9em">
            {"The output is in Medior."}
          </Text>
        ) : job.final_media.kind === "image" || final?.status === "IMPORTED" ? (
          <Text preset="sub-text" fontSize="0.9em">
            {"Loading the output…"}
          </Text>
        ) : getIsImporting(final) ? (
          <Text preset="sub-text" fontSize="0.9em">
            {"Importing the output…"}
          </Text>
        ) : (
          <Text preset="sub-text" fontSize="0.9em">
            {"Save the video to Medior to preview it."}
          </Text>
        )}
      </View>

      <View row align="center" justify="space-between" spacing="0.3rem">
        <View row align="center" spacing="0.2rem">
          {job.final_media && (finalFile || !job.final_media.released) && (
            <IconButton name="OpenInNew" tooltip="Open" onClick={handleOpen} />
          )}

          {!job.final_media || finalFile ? null : final?.status === "ERROR" ? (
            <>
              <NotInMediorIcon />

              <TooltipWrapper tooltip={final.error}>
                <Chip label="Import Failed" bgColor={colors.custom.red} />
              </TooltipWrapper>

              <IconButton name="Refresh" tooltip="Retry Import" onClick={handleImport} />
            </>
          ) : getIsImporting(final) ? (
            <Chip label="Importing…" icon="Download" />
          ) : (
            <>
              <NotInMediorIcon />

              <IconButton name="Download" tooltip="Save to Medior" onClick={handleImport} />
            </>
          )}

          {stitchedFile ? (
            <IconButton
              name="MergeType"
              tooltip="Open Stitched Video"
              onClick={() => openLinkedFile(stitchedFile)}
            />
          ) : job.segment?.stitched && getIsImporting(stitched) ? (
            <Chip label="Importing Stitch…" icon="MergeType" />
          ) : job.segment?.stitched ? (
            <NotInMediorIcon tooltip="Stitched video not in Medior" />
          ) : null}
        </View>

        {job.final_audio.length > 1 && (
          <View row align="center" spacing="0.2rem">
            {job.final_audio.map(({ track }) => {
              const isShown = track === job.soundtrack?.track;
              const label = SOUNDTRACK_LABELS[track].toLowerCase();

              return (
                <TabButton
                  key={track}
                  text={SOUNDTRACK_BUTTON_LABELS[track]}
                  onClick={() => handleSoundtrack(track)}
                  disabled={!isShown && (isActive || isEditing)}
                  tooltip={
                    isActive
                      ? "Wait for the job's phase to finish."
                      : isEditing
                        ? "Close the editor first."
                        : isShown || job.soundtrack?.videos?.[track]
                          ? undefined
                          : `Copies the video with the ${label}.`
                  }
                  isActive={isShown}
                  dense
                />
              );
            })}
          </View>
        )}
      </View>
    </View>
  );
});

const useClasses = makeClasses({
  thumbnail: {
    cursor: "pointer",
    width: "100%",
    height: "100%",
  },
});
