import { openAsBlob } from "fs";
import path from "path";
import * as models from "medior/_generated/server/models";
import { serverShutdownSignal } from "trabecula/utils/process";
import { getComfyClipIds, importComfyClip } from "medior/server/database/comfy-jobs";
import type {
  ComfyClipRequest,
  ComfyJobInput,
  MomoClip,
  MomoClipSource,
  MomoUploadedInput,
} from "medior/utils/common";
import { getThumbNtfsIdentity, objectIds, sortByStoredNtfsIdentity } from "medior/utils/server";
import { comfyRequest } from "medior/utils/server/comfy";
import { getFfmpegPath } from "medior/utils/server/ffmpeg";
import { getDriveResource } from "medior/utils/server/media-output";
import { withResources } from "medior/utils/server/work-signal";

/** A file to send as an input: a Medior image, audio file, or clip whole, or a clip cut from a video, which is imported into Medior. */
export interface ComfyInputRequest {
  clip?: ComfyClipRequest;
  fileId?: string;
  kind: ComfyJobInput["kind"];
}

/** A send in progress, with the clip ComfyUI is cutting, which stopping it cancels. */
interface ActiveSend {
  clipToken: string;
  controller: AbortController;
}

/** A file's value in ComfyUI's input folder, the Medior file the input takes, and a clip's length, as ComfyUI measured a new clip or Medior one sent again. */
interface SentInput {
  duration: number | null;
  fileId: string;
  value: string;
}

/** momo-minimax refuses uploaded names longer than this. */
const MAX_UPLOAD_NAME_LENGTH = 240;

const activeSends = new Map<string, ActiveSend>();

/** The stored file's own name, or its checksum for a name too long to upload. */
const getUploadName = (file: Pick<models.FileSchema, "ext" | "hash" | "path">) => {
  const name = path.basename(file.path);
  return name.length > MAX_UPLOAD_NAME_LENGTH ? `${file.hash}.${file.ext}` : name;
};

/** Cuts the clip with momo-minimax's Clip From File, which reads the video where it is, so a long video is never copied whole. */
const cutClip = async (clip: ComfyClipRequest, send: ActiveSend) => {
  const source = await comfyRequest<MomoClipSource>("/h3-library/clips/sources", {
    body: { path: clip.path },
    signal: send.controller.signal,
  });

  send.clipToken = source.token;
  send.controller.signal.throwIfAborted();

  // ComfyUI keeps cutting after a request is dropped, so stopping cancels the clip by its token, which ends this request with momo-minimax's error.
  const created = await comfyRequest<MomoClip>("/h3-library/clips", {
    body: { end: clip.end, ffmpeg: getFfmpegPath(), start: clip.start, token: source.token },
  });

  send.clipToken = null;
  return created;
};

/**
 * Sends files to ComfyUI's input folder, returning the value each one's input takes, the Medior file it takes, and each clip's length, in the order given.
 * Files are read one at a time in disk order, each while holding its drive's lock, which video imports take too, so a hard drive streams one of them at a time.
 * Each clip is imported into Medior once it's cut, with the tags of the Medior file it was cut from.
 */
export const sendComfyInputs = async (requestId: string, inputs: ComfyInputRequest[]) => {
  if (activeSends.has(requestId)) throw new Error("These inputs are already being sent.");

  const send: ActiveSend = { clipToken: null, controller: new AbortController() };
  const sent = new Map<ComfyInputRequest, SentInput>();

  activeSends.set(requestId, send);

  try {
    const files = new Map(
      (
        await models.FileModel.find({
          _id: {
            $in: objectIds(
              inputs.map((input) => input.clip?.sourceFileId ?? input.fileId).filter(Boolean),
            ),
          },
        })
          .select({
            duration: 1,
            ext: 1,
            hash: 1,
            path: 1,
            tagIds: 1,
            "thumb.ntfsFileId": 1,
            "thumb.ntfsVolumeId": 1,
          })
          .lean()
      ).map((file) => [String(file._id), file]),
    );

    // A video goes whole only when it's already a clip; any other is cut first.
    const clipIds = await getComfyClipIds(
      inputs.filter((input) => input.kind === "video" && !input.clip).map(({ fileId }) => fileId),
    );

    const ordered = sortByStoredNtfsIdentity(inputs, (input) =>
      getThumbNtfsIdentity(files.get(input.clip?.sourceFileId ?? input.fileId)),
    );

    for (const input of ordered) {
      const file = files.get(input.clip?.sourceFileId ?? input.fileId);
      if (input.kind === "video" && !input.clip && !clipIds.has(input.fileId))
        throw new Error("Choose the part of the video to send.");
      if (!input.clip && !file) throw new Error("A file to send is no longer in the library.");

      const disks = [await getDriveResource(input.clip?.path ?? file.path)].filter(Boolean);
      const signals = [serverShutdownSignal, send.controller.signal];

      if (input.clip) {
        const clip = await withResources(
          disks,
          0,
          signals,
          async () => await cutClip(input.clip, send),
        );
        send.controller.signal.throwIfAborted();

        // The clip is imported after its source's drive is released, since importing takes drive locks of its own.
        const fileId = await importComfyClip(
          clip,
          (file?.tagIds ?? []).map(String),
          send.controller.signal,
        );

        sent.set(input, { duration: clip.duration, fileId, value: clip.value });
      } else {
        const uploaded = await withResources(disks, 0, signals, async () => {
          const form = new FormData();
          form.append("file", await openAsBlob(file.path), getUploadName(file));

          return await comfyRequest<MomoUploadedInput>("/h3-library/inputs/upload", {
            body: form,
            query: { kind: input.kind },
            signal: send.controller.signal,
          });
        });

        sent.set(input, {
          duration: input.kind === "video" ? (file.duration ?? null) : null,
          fileId: input.fileId,
          value: uploaded.value,
        });
      }

      send.controller.signal.throwIfAborted();
    }

    return inputs.map((input) => sent.get(input));
  } finally {
    activeSends.delete(requestId);
  }
};

/** Opens a video on this machine for Clip From File, returning its length, size, frame rate, and whether it has audio. */
export const openComfyClipSource = async (filePath: string) =>
  await comfyRequest<MomoClipSource>("/h3-library/clips/sources", { body: { path: filePath } });

/** Stops a send, cancelling the clip ComfyUI is cutting, whose partial file it removes. */
export const stopComfyInputs = async (requestId: string) => {
  const send = activeSends.get(requestId);
  if (!send) return;

  send.controller.abort();

  if (send.clipToken)
    await comfyRequest("/h3-library/clips/cancel", { body: { token: send.clipToken } });
};
