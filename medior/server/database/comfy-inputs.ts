import { openAsBlob } from "fs";
import path from "path";
import { serverShutdownSignal } from "trabecula/utils/process";
import * as models from "medior/_generated/server/models";
import { importComfyClip } from "medior/server/database/comfy-jobs";
import type {
  ComfyClipRequest,
  ComfyJobInput,
  MomoClip,
  MomoClipSource,
  MomoUploadedInput,
} from "medior/utils/common";
import { getThumbNtfsIdentity, objectIds, sortByStoredNtfsIdentity } from "medior/utils/server";
import { comfyRequest, getIsComfyLocal } from "medior/utils/server/comfy";
import { getFfmpegPath } from "medior/utils/server/ffmpeg";
import { getDriveResource } from "medior/utils/server/media-output";
import { withResources } from "medior/utils/server/work-signal";

export interface ComfyInputRequest {
  clip?: ComfyClipRequest;
  fileId?: string;
  kind: ComfyJobInput["kind"];
}

interface ActiveSend {
  clipToken: string;
  controller: AbortController;
}

interface SentInput {
  duration: number | null;
  fileId: string;
  value: string;
}

const MAX_UPLOAD_NAME_LENGTH = 240;

const activeSends = new Map<string, ActiveSend>();

const getUploadName = (file: Pick<models.FileSchema, "ext" | "hash" | "path">) => {
  const name = path.basename(file.path);
  return name.length > MAX_UPLOAD_NAME_LENGTH ? `${file.hash}.${file.ext}` : name;
};

const cutClip = async (clip: ComfyClipRequest, send: ActiveSend) => {
  const source = await comfyRequest<MomoClipSource>("/h3-library/clips/sources", {
    body: { path: clip.path },
    signal: send.controller.signal,
  });

  send.clipToken = source.token;
  send.controller.signal.throwIfAborted();

  const created = await comfyRequest<MomoClip>("/h3-library/clips", {
    body: {
      crop: clip.crop ?? null,
      end: clip.end,
      ffmpeg: getIsComfyLocal() ? getFfmpegPath() : "ffmpeg",
      start: clip.start,
      token: source.token,
    },
  });

  send.clipToken = null;
  return created;
};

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

    const ordered = sortByStoredNtfsIdentity(inputs, (input) =>
      getThumbNtfsIdentity(files.get(input.clip?.sourceFileId ?? input.fileId)),
    );

    for (const input of ordered) {
      const file = files.get(input.clip?.sourceFileId ?? input.fileId);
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

export const openComfyClipSource = async (filePath: string) =>
  await comfyRequest<MomoClipSource>("/h3-library/clips/sources", { body: { path: filePath } });

export const stopComfyInputs = async (requestId: string) => {
  const send = activeSends.get(requestId);
  if (!send) return;

  send.controller.abort();

  if (send.clipToken)
    await comfyRequest("/h3-library/clips/cancel", { body: { token: send.clipToken } });
};
