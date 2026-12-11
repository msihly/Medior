import { shell } from "@electron/remote";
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
import { ComfyLivePreview, useStores } from "medior/store";
import { colors, makeClasses, toast, useLazyLoad } from "medior/utils/client";
import {
  ComfyJobInput,
  ComfyJobOutput,
  ComfyLinkedFile,
  CONSTANTS,
  MomoJob,
  MomoJobMedia,
  MomoMediaReference,
  MomoSoundtrack,
} from "medior/utils/common";
import { useComfyFile, useComfyMedia, useFullscreen } from "./hooks";
import { openComfyFile, openLinkedFile, parseComfyInputValue } from "./utils";

const SOUNDTRACK_BUTTON_LABELS: Record<MomoSoundtrack, string> = {
  generated: "Generated",
  source: "Source",
};

const SOUNDTRACK_LABELS: Record<MomoSoundtrack, string> = {
  generated: "Generated Audio",
  source: "Source Audio",
};

/** Whether a link's input takes the file, by the folder and path its value names. */
const isInputOf = (input: ComfyJobInput, media: MomoMediaReference) => {
  const reference = parseComfyInputValue(input.value);

  return (
    reference.filename === media.filename &&
    reference.subfolder === media.subfolder &&
    reference.type === media.type
  );
};

const isSameFile = (output: ComfyJobOutput, reference: MomoMediaReference) =>
  output.filename === reference.filename &&
  output.subfolder === reference.subfolder &&
  output.folder === reference.type;

export interface NotInMediorIconProps {
  tooltip?: string;
}

/** Marks a file in ComfyUI's folders that no Medior file holds. */
export const NotInMediorIcon = Comp(({ tooltip = "Not in Medior" }: NotInMediorIconProps) => (
  <TooltipWrapper tooltip={tooltip}>
    <Icon name="LinkOff" color={colors.custom.orange} size="1.2em" />
  </TooltipWrapper>
));

/* -------------------------------------------------------------------------- */
/*                                   OUTPUT                                   */
/* -------------------------------------------------------------------------- */
export interface ComfyJobOutputMediaProps {
  job: MomoJob;
}

/** The job's result once finalized, or what shows of it before, in a frame as tall on every card, so the sections below it line up across a row. */
export const ComfyJobOutputMedia = Comp(({ job }: ComfyJobOutputMediaProps) =>
  job.finalized ? <FinalOutput job={job} /> : <PendingOutput job={job} />,
);

/** The job's latest sampling preview, or a note until the job is finalized. */
const PendingOutput = Comp(({ job }: ComfyJobOutputMediaProps) => {
  const stores = useStores();

  const { css } = useClasses(null);

  const preview = stores.comfy.getPreview(job);

  return (
    <View column justify="center" align="center" position="relative" className={css.frame}>
      {preview ? (
        <LivePreview jobId={job.id} preview={preview} />
      ) : (
        <Text preset="sub-text" fontSize="0.9em">
          {"The output shows here once the job is finalized."}
        </Text>
      )}
    </View>
  );
});

interface LivePreviewProps {
  jobId: string;
  preview: ComfyLivePreview;
}

/**
 * The preview's frames one at a time, cut from the side-by-side image momo-minimax sends, with a pager when it holds several that moves only this job's preview.
 * Full screen puts the window in full screen with the preview and its pager covering all of it but the title bar.
 */
const LivePreview = Comp(({ jobId, preview }: LivePreviewProps) => {
  const stores = useStores();
  const store = stores.comfy;

  const { isFullscreen, toggleFullscreen } = useFullscreen();

  const { css, cx } = useClasses(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);

  const frames = preview.frames ?? [null];
  const index = Math.min(preview.tile, frames.length - 1);

  useEffect(() => {
    let isCancelled = false;
    const image = new Image();

    image.onload = () => {
      const canvas = canvasRef.current;
      if (isCancelled || !canvas) return;

      const width = image.width / frames.length;

      canvas.width = width;
      canvas.height = image.height;
      canvas
        .getContext("2d")
        .drawImage(image, index * width, 0, width, image.height, 0, 0, width, image.height);
    };

    image.src = preview.path;

    return () => {
      isCancelled = true;
    };
  }, [preview.path, index, frames.length]);

  const handleStep = (step: number) => store.setPreviewTile(jobId, index + step);

  return (
    <View
      column
      justify="center"
      align="center"
      position={isFullscreen ? "fixed" : "relative"}
      className={cx(css.preview, isFullscreen && css.fullscreen)}
    >
      <View
        component="canvas"
        ref={canvasRef}
        aria-label="Sampling Preview"
        className={css.media}
      />

      <IconButton
        name={isFullscreen ? "FullscreenExit" : "Fullscreen"}
        tooltip={isFullscreen ? "Exit Full Screen" : "Full Screen"}
        onClick={toggleFullscreen}
        className={css.fullscreenButton}
      />

      {frames.length > 1 && (
        <View row align="center" spacing="0.2rem" className={css.pager}>
          <IconButton
            name="NavigateBefore"
            tooltip="Previous Frame"
            onClick={() => handleStep(-1)}
            disabled={index === 0}
          />

          <Text fontSize="0.85em">{`Frame ${frames[index]} · ${index + 1}/${frames.length}`}</Text>

          <IconButton
            name="NavigateNext"
            tooltip="Next Frame"
            onClick={() => handleStep(1)}
            disabled={index === frames.length - 1}
          />
        </View>
      )}
    </View>
  );
});

/**
 * The job's shown output: the Medior file it was imported as, by its thumbnail, which a click opens in a carousel, or else an image in ComfyUI's output folder, loaded once the card comes into view.
 * Until either shows, the job's latest sampling preview stays in its place.
 * A video isn't played on the card, so the carousel holds the only one loaded; one not in Medior opens with the default program.
 * Beside it are its import, its soundtrack toggles, and the video stitched from its split.
 */
const FinalOutput = Comp(({ job }: ComfyJobOutputMediaProps) => {
  const stores = useStores();
  const store = stores.comfy;
  const library = store.library;

  const { css } = useClasses(null);

  const [isOutputWanted, setIsOutputWanted] = useState(false);

  const frameRef = useRef<HTMLDivElement>(null);

  const isVisible = useLazyLoad(frameRef);

  const link = library.links[job.id];
  const isActive = Object.keys(job.active).length > 0;
  const isEditing = store.editor.isOpen && store.editor.jobId === job.id;

  const getOutput = (reference: MomoMediaReference, kind: ComfyJobOutput["kind"]) =>
    link?.outputs.find((output) => output.kind === kind && isSameFile(output, reference));

  // An output that failed to import or was deleted from Medior waits to be imported by hand.
  const getIsImporting = (output: ComfyJobOutput) =>
    output ? !["DELETED", "ERROR"].includes(output.status) : !!link?.autoImport;

  const final = job.final_media ? getOutput(job.final_media, "final") : null;
  const finalFile = final?.fileId ? library.files[final.fileId] : null;
  const stitched = job.segment?.stitched ? getOutput(job.segment.stitched, "stitched") : null;
  const stitchedFile = stitched?.fileId ? library.files[stitched.fileId] : null;

  // A file momo-minimax deleted for Medior is an empty placeholder, so it's never downloaded.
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

  // An image loaded once stays loaded when the card scrolls away.
  useEffect(() => {
    if (isVisible) setIsOutputWanted(true);
  }, [isVisible]);

  // The output replaces the sampling preview for good.
  useEffect(() => {
    if (isOutputShown) store.dropPreview(job.id);
  }, [isOutputShown]);

  // Outputs Medior already holds are skipped and named.
  const handleImport = async () => {
    const res = await store.importOutputs(job);

    if (!res.success) toast.error(res.error);
    else if (res.data.held.length) toast.info(res.data.held.join(" "));
  };

  /** An imported output opens in a carousel, and one that isn't with the default program. */
  const handleOpen = () => {
    if (finalFile) openLinkedFile(finalFile);
    else openComfyFile({ jobId: job.id, media: job.final_media, version: job.updated_at });
  };

  /** The shown soundtrack's toggle stays active without swapping anything. */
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
        className={css.frame}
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
              className={css.media}
            />

            {job.final_media.kind === "video" && (
              <Icon name="PlayArrow" color={colors.custom.white} className={css.videoMark} />
            )}
          </View>
        ) : comfyOutput.path ? (
          <View component="img" src={comfyOutput.path} alt="Final Output" className={css.media} />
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

/* -------------------------------------------------------------------------- */
/*                                   INPUTS                                   */
/* -------------------------------------------------------------------------- */
export interface ComfyJobInputMediaProps {
  job: MomoJob;
}

/**
 * The images and videos the job's workflow loads: the Medior files they came from, which a double-click opens in a carousel with each other, or ComfyUI's thumbnails of the others, which a double-click opens with the default program.
 * The SAM mask preview its Encode saved follows them.
 * The row is as tall on every card, with or without inputs, so the sections below it line up across a row.
 */
export const ComfyJobInputMedia = Comp(({ job }: ComfyJobInputMediaProps) => {
  const stores = useStores();
  const library = stores.comfy.library;

  const link = library.links[job.id];
  const hiddenCount = job.summary.media_total - job.summary.media.length;

  const inputs = job.summary.media.map((media) => {
    const input = link?.inputs.find((current) => isInputOf(current, media));
    return { file: input ? library.files[String(input.fileId)] : null, media };
  });
  const fileIds = [...new Set(inputs.filter(({ file }) => file).map(({ file }) => file.id))];

  return (
    <View row align="center" spacing="0.3rem" minHeight="4.5rem" overflow="auto hidden">
      {!job.summary.media.length && !job.mask_preview && (
        <Text preset="sub-text" fontSize="0.9em">
          {"No image or video inputs"}
        </Text>
      )}

      {inputs.map(({ file, media }) =>
        file ? (
          <LinkedInput key={media.node_id} file={file} fileIds={fileIds} media={media} />
        ) : (
          <ComfyInput key={media.node_id} job={job} media={media} />
        ),
      )}

      {hiddenCount > 0 && <Chip label={`+${hiddenCount}`} />}

      {job.mask_preview && <MaskInput job={job} />}
    </View>
  );
});

interface LinkedInputProps {
  file: ComfyLinkedFile;
  /** The job's input files in Medior, which its carousel holds. */
  fileIds: string[];
  media: MomoJobMedia;
}

const LinkedInput = Comp(({ file, fileIds, media }: LinkedInputProps) => {
  const { css } = useClasses(null);

  return (
    <TooltipWrapper tooltip={`${media.label} · ${file.originalName}`}>
      <View position="relative" flex="none" onDoubleClick={() => openLinkedFile(file, fileIds)}>
        <FileBase.Image
          thumb={file.thumb}
          fileId={file.id}
          title={file.originalName}
          fit="cover"
          draggable={false}
          className={css.input}
        />

        {media.kind === "video" && (
          <Icon name="PlayArrow" color={colors.custom.white} className={css.videoMark} />
        )}
      </View>
    </TooltipWrapper>
  );
});

interface ComfyInputProps {
  job: MomoJob;
  media: MomoJobMedia;
}

/** An input that isn't a Medior file, shown by ComfyUI's thumbnail, which waits while momo-minimax defers it, with a button that saves it to Medior. */
const ComfyInput = Comp(({ job, media }: ComfyInputProps) => {
  const stores = useStores();

  const { css } = useClasses(null);

  const [isImporting, setIsImporting] = useState(false);

  const thumbnail = useComfyMedia(media.url, !!media.url);

  const handleImport = async () => {
    setIsImporting(true);
    const res = await stores.comfy.importInput({ job, media });
    setIsImporting(false);

    if (!res.success) toast.error(res.error);
  };

  // A file momo-minimax deleted for Medior is an empty placeholder, so it's neither opened nor saved.
  const handleOpen = () => {
    if (!media.released) openComfyFile({ jobId: job.id, media, version: job.updated_at });
  };

  return (
    <View position="relative" flex="none">
      <TooltipWrapper
        tooltip={`${media.label} · ${media.filename} · ${media.released ? "In Medior" : "Not in Medior"}`}
      >
        <View position="relative" flex="none" onDoubleClick={handleOpen}>
          {thumbnail.path ? (
            <View
              component="img"
              src={thumbnail.path}
              alt={media.label}
              draggable={false}
              className={css.input}
            />
          ) : (
            <View column justify="center" align="center" className={css.input}>
              <Text preset="sub-text" whiteSpace="normal" textAlign="center">
                {thumbnail.isPending ? "Thumbnail pending" : media.filename}
              </Text>
            </View>
          )}

          {media.kind === "video" && (
            <Icon name="PlayArrow" color={colors.custom.white} className={css.videoMark} />
          )}
        </View>
      </TooltipWrapper>

      {!media.released && (
        <IconButton
          name="Download"
          tooltip={isImporting ? "Saving to Medior…" : "Save to Medior"}
          onClick={handleImport}
          disabled={isImporting}
          padding={{ all: "0.1rem" }}
          iconProps={{ color: colors.custom.orange, size: "1rem" }}
          className={css.saveButton}
        />
      )}
    </View>
  );
});

interface MaskInputProps {
  job: MomoJob;
}

/**
 * The SAM mask preview the job's Encode saved, with the regenerated areas tinted pink, downloaded once the card comes into view.
 * A double-click opens the whole video with the default program, or tries again after a failed download.
 */
const MaskInput = Comp(({ job }: MaskInputProps) => {
  const { css } = useClasses(null);

  const [isWanted, setIsWanted] = useState(false);

  const tileRef = useRef<HTMLDivElement>(null);

  const isVisible = useLazyLoad(tileRef);

  const mask = useComfyMedia(job.mask_preview, isWanted);

  // A mask loaded once stays loaded when the card scrolls away, as outputs do.
  useEffect(() => {
    if (isVisible) setIsWanted(true);
  }, [isVisible]);

  const handleOpen = async () => {
    if (!mask.path) mask.retry();
    else {
      const error = await shell.openPath(mask.path);
      if (error) toast.error(error);
    }
  };

  return (
    <TooltipWrapper tooltip={mask.error || "SAM Mask · Regenerated areas tinted pink"}>
      <View ref={tileRef} position="relative" flex="none" onDoubleClick={handleOpen}>
        {mask.path ? (
          <View component="video" src={mask.path} muted preload="metadata" className={css.input} />
        ) : (
          <View column justify="center" align="center" className={css.input}>
            <Text preset="sub-text" whiteSpace="normal" textAlign="center">
              {mask.error ? "SAM Mask failed" : "SAM Mask"}
            </Text>
          </View>
        )}

        <Icon name="PlayArrow" color={colors.custom.white} className={css.videoMark} />
      </View>
    </TooltipWrapper>
  );
});

const useClasses = makeClasses({
  input: {
    cursor: "pointer",
    height: "4.5rem",
    width: "4.5rem",
    objectFit: "cover",
    borderRadius: "0.3rem",
    border: `1px solid ${colors.border}`,
    backgroundColor: colors.background,
    overflow: "hidden",
  },
  frame: {
    flexShrink: 0,
    width: "100%",
    height: "14rem",
    borderRadius: "0.3rem",
    border: `1px solid ${colors.border}`,
    backgroundColor: colors.background,
    overflow: "hidden",
  },
  media: {
    width: "100%",
    height: "100%",
    objectFit: "contain",
  },
  preview: {
    width: "100%",
    height: "100%",
  },
  // Full screen, the preview covers the window apart from its title bar, above the app's dialogs and below its tooltips and toasts. Its height comes from its insets, so the pager stays above the window's bottom.
  fullscreen: {
    inset: `${CONSTANTS.WINDOW.TITLE_BAR.HEIGHT}px 0 0`,
    height: "auto",
    zIndex: 1400,
    backgroundColor: colors.background,
  },
  thumbnail: {
    cursor: "pointer",
    width: "100%",
    height: "100%",
  },
  pager: {
    position: "absolute",
    bottom: "0.3rem",
    left: "50%",
    transform: "translateX(-50%)",
    padding: "0 0.3rem",
    borderRadius: "0.3rem",
    backgroundColor: colors.overlay,
  },
  fullscreenButton: {
    position: "absolute",
    top: "0.3rem",
    right: "0.3rem",
    backgroundColor: colors.overlay,
    borderRadius: "0.3rem",
  },
  saveButton: {
    position: "absolute",
    top: "0.2rem",
    right: "0.2rem",
    backgroundColor: colors.overlay,
    borderRadius: "0.2rem",
  },
  videoMark: {
    position: "absolute",
    bottom: "0.2rem",
    left: "0.2rem",
    backgroundColor: colors.overlay,
    borderRadius: "0.2rem",
  },
});
