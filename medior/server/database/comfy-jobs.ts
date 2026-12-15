import fs from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { serverShutdownSignal } from "trabecula/utils/process";
import {
  checkFileExists,
  fileLog,
  getInstanceKey,
  getInstanceTempPath,
} from "trabecula/utils/server";
import * as models from "medior/_generated/server/models";
import * as actions from "medior/server/database/actions";
import { FileOperationModel } from "medior/server/database/file-operations";
import type { Job } from "medior/server/database/jobs";
import { importMedia, MediaImportInput } from "medior/server/database/media-import";
import { mediaPathKey } from "medior/server/database/media-paths";
import {
  chunkArray,
  ComfyJobInput,
  ComfyJobOutput,
  dayjs,
  getCountLabel,
  MomoClip,
  MomoJob,
  MomoJobFiles,
  MomoJobPage,
  MomoKind,
  MomoKindId,
  MomoMediaReference,
  MomoSoundtrack,
  normalizeComfyJson,
} from "medior/utils/common";
import { getConfig, getIsLinkedPath, leanModelToJson, objectIds } from "medior/utils/server";
import {
  comfyFetch,
  comfyRequest,
  getComfyStatus,
  getIsComfyLocal,
  onComfyEvents,
  saveComfyResponse,
} from "medior/utils/server/comfy";
import { withResources } from "medior/utils/server/work-signal";

const IMPORT_RESOURCE = "comfyOutputs";

const withComfyLink = async <T>(momoJobId: string, run: () => Promise<T>) =>
  await withResources([`comfyLink:${momoJobId}`], 0, [serverShutdownSignal], run);

const OUTPUT_FOLDER = getInstanceTempPath("medior-comfy-outputs");

type LinkFields = Pick<
  models.ComfyJobSchema,
  "autoImport" | "characterPresetId" | "momoJobId" | "name" | "segmentGroup"
> & {
  inputs?: ComfyJobInput[];
  outputs?: ComfyJobOutput[];
};

const createOrExtendLink = async ({
  autoImport,
  characterPresetId,
  inputs = [],
  momoJobId,
  name,
  outputs = [],
  segmentGroup,
}: LinkFields) => {
  const existing = leanModelToJson<models.ComfyJobSchema>(
    await models.ComfyJobModel.findOne({ momoJobId }).lean(),
  );

  if (existing) {
    const updates = {
      autoImport: existing.autoImport || autoImport,
      characterPresetId:
        characterPresetId === undefined ? existing.characterPresetId : characterPresetId,
      inputs: [
        ...existing.inputs.filter(
          (current) => !inputs.some((input) => input.fieldId === current.fieldId),
        ),
        ...inputs,
      ],
      name,
      outputs: [
        ...existing.outputs.filter(
          (current) => !outputs.some((output) => isSameOutput(current, output)),
        ),
        ...outputs,
      ],
      segmentGroup: segmentGroup ?? existing.segmentGroup,
    };

    const res = await actions.updateComfyJob({ args: { id: existing.id, updates } });
    if (!res.success) throw new Error(res.error);

    return { ...existing, ...updates };
  } else {
    const now = dayjs().toISOString();

    const res = await actions.createComfyJob({
      args: {
        autoImport,
        characterPresetId,
        dateCreated: now,
        dateModified: now,
        inputs,
        momoJobId,
        name,
        outputs,
        segmentGroup,
      },
    });
    if (!res.success) throw new Error(res.error);

    return res.data;
  }
};

export const linkComfyJob = async (fields: LinkFields) =>
  await withComfyLink(fields.momoJobId, async () => await createOrExtendLink(fields));

export const updateComfyJobLink = async (
  momoJobId: string,
  updates: Partial<models.ComfyJobSchema>,
) => {
  const link = await models.ComfyJobModel.findOne({ momoJobId }).select({ _id: 1 }).lean();
  if (!link) return false;

  const res = await actions.updateComfyJob({ args: { id: String(link._id), updates } });
  if (!res.success) throw new Error(res.error);

  return true;
};

export const getComfyClipIds = async (fileIds: string[]) => {
  const ids = new Set(fileIds);
  if (!ids.size) return new Set<string>();

  const links = await models.ComfyJobModel.find({
    inputs: { $elemMatch: { fileId: { $in: objectIds([...ids]) }, kind: "video" } },
  })
    .select({ inputs: 1 })
    .lean();

  return new Set(
    links.flatMap((link) =>
      link.inputs
        .filter((input) => input.kind === "video" && ids.has(String(input.fileId)))
        .map((input) => String(input.fileId)),
    ),
  );
};

export const markComfyJobDeleted = async (momoJobId: string) =>
  await updateComfyJobLink(momoJobId, { dateDeleted: dayjs().toISOString() });

export const setComfyJobLink = async (
  job: MomoJob,
  { characterPresetId, inputs }: { characterPresetId?: string; inputs?: ComfyJobInput[] },
) =>
  await withComfyLink(job.id, async () => {
    const updates = {
      ...(characterPresetId !== undefined && { characterPresetId }),
      ...(inputs && { inputs }),
      name: job.title,
    };

    if (!(await updateComfyJobLink(job.id, updates)))
      await createOrExtendLink({
        autoImport: false,
        characterPresetId,
        inputs,
        momoJobId: job.id,
        name: job.title,
      });
  });

const isSameOutput = (a: ComfyJobOutput, b: ComfyJobOutput) =>
  a.kind === b.kind &&
  a.filename === b.filename &&
  a.subfolder === b.subfolder &&
  a.folder === b.folder;

const getJobOutputs = (job: MomoJob) => {
  const outputs: ComfyJobOutput[] = [];

  const makeOutput = (
    reference: MomoMediaReference,
    kind: ComfyJobOutput["kind"],
    track?: MomoSoundtrack,
  ): ComfyJobOutput => ({
    filename: reference.filename,
    folder: reference.type,
    kind,
    revision: job.revision,
    status: "PENDING",
    subfolder: reference.subfolder,
    track,
  });

  if (job.finalized && job.soundtrack) {
    for (const [track, video] of Object.entries(job.soundtrack.videos))
      outputs.push(makeOutput(video, "final", track as MomoSoundtrack));
  } else if (job.finalized && job.final_media) outputs.push(makeOutput(job.final_media, "final"));

  if (job.segment?.stitched) outputs.push(makeOutput(job.segment.stitched, "stitched"));

  return outputs;
};

const getComfyMetadata = async (momoJobId: string) => {
  const [{ prompt }, { workflow }] = await Promise.all([
    comfyRequest<{ prompt: unknown }>(`/h3-library/jobs/${momoJobId}/prompt`),
    comfyRequest<{ workflow: unknown }>(`/h3-library/jobs/${momoJobId}/workflow`),
  ]);

  return {
    comfyPrompt: normalizeComfyJson(JSON.stringify(prompt)) ?? undefined,
    comfyWorkflow: normalizeComfyJson(JSON.stringify(workflow)) ?? undefined,
  };
};

const removeUnusedDownload = async (filePath: string) => {
  try {
    const isUsed = await FileOperationModel.exists({
      $or: [{ sourcePath: filePath }, { "cleanup.pathKey": mediaPathKey(filePath) }],
    });

    if (!isUsed) await fs.rm(filePath, { force: true });
  } catch (error) {
    fileLog(`[ComfyUI] Couldn't remove the download ${filePath}: ${error.message}`, {
      type: "error",
    });
  }
};

export const clearComfyOutputs = async () => {
  try {
    if (!(await checkFileExists(OUTPUT_FOLDER))) return;

    for (const name of await fs.readdir(OUTPUT_FOLDER))
      await removeUnusedDownload(path.join(OUTPUT_FOLDER, name));
  } catch (error) {
    fileLog(`[ComfyUI] Couldn't clear ${OUTPUT_FOLDER}: ${error.message}`, { type: "error" });
  }
};

const importComfyFile = async (
  reference: MomoMediaReference,
  args: Pick<MediaImportInput, "comfyPrompt" | "comfyWorkflow" | "tagIds">,
) => {
  const res = await comfyFetch("/view", {
    query: { filename: reference.filename, subfolder: reference.subfolder, type: reference.type },
  });
  if (!res.ok || !res.body)
    throw new Error(`ComfyUI could not send ${reference.filename}: HTTP ${res.status}.`);

  const tempPath = path.join(OUTPUT_FOLDER, `${randomUUID()}${path.extname(reference.filename)}`);

  await saveComfyResponse(res, tempPath);

  try {
    const { size } = await fs.stat(tempPath);

    const result = await importMedia({
      ...args,
      deleteOnImport: true,
      ext: path.extname(reference.filename).slice(1).toLowerCase(),
      ignorePrevDeleted: false,
      originalName: reference.filename,
      originalPath: tempPath,
      size,
    });
    if (!result.file) throw new Error("The importer did not keep it.");

    return result.file.id;
  } catch (error) {
    await removeUnusedDownload(tempPath);
    throw error;
  }
};

export const importComfyClip = async (clip: MomoClip, tagIds: string[], signal: AbortSignal) =>
  await withResources(
    [IMPORT_RESOURCE],
    0,
    [serverShutdownSignal, signal],
    async () =>
      await importComfyFile(
        { filename: clip.name, subfolder: clip.subfolder, type: clip.type },
        { tagIds },
      ),
  );

const findImportedStitch = async (segmentGroup: string, output: ComfyJobOutput) => {
  const link = await models.ComfyJobModel.findOne({
    outputs: {
      $elemMatch: {
        filename: output.filename,
        kind: "stitched",
        status: "IMPORTED",
        subfolder: output.subfolder,
      },
    },
    segmentGroup,
  })
    .select({ outputs: 1 })
    .lean();

  const imported = link?.outputs.find(
    (existing) => isSameOutput(existing, output) && existing.status === "IMPORTED",
  );

  return imported ? String(imported.fileId) : null;
};

const saveOutput = async (momoJobId: string, output: ComfyJobOutput) =>
  await withComfyLink(momoJobId, async () => {
    const link = leanModelToJson<models.ComfyJobSchema>(
      await models.ComfyJobModel.findOne({ momoJobId }).select({ outputs: 1 }).lean(),
    );
    const outputs = [...link.outputs.filter((existing) => !isSameOutput(existing, output)), output];

    const res = await actions.updateComfyJob({ args: { id: link.id, updates: { outputs } } });
    if (!res.success) throw new Error(res.error);
  });

const archiveComfyJobOutputs = async (job: MomoJob) =>
  await withResources([IMPORT_RESOURCE], 0, [serverShutdownSignal], async () => {
    const isCurrentFinal = (output: ComfyJobOutput) =>
      output.kind === "final" && output.revision === job.revision;

    const isCurrentOutput = (output: ComfyJobOutput) =>
      isCurrentFinal(output) && output.status === "IMPORTED" && !!output.fileId;

    const isDeletedOutput = (output: ComfyJobOutput) =>
      isCurrentFinal(output) && output.status === "DELETED";

    const link = await models.ComfyJobModel.findOne({ momoJobId: job.id })
      .select({ outputs: 1 })
      .lean();

    const fileIds = (link?.outputs ?? [])
      .filter(isCurrentOutput)
      .map((output) => String(output.fileId));
    if (!fileIds.length && !link?.outputs.some(isDeletedOutput)) return;

    if (fileIds.length) {
      const res = await actions.setFileIsArchived({ fileIds, isArchived: true });
      if (!res.success) throw new Error(res.error);
    }

    await withComfyLink(job.id, async () => {
      const current = leanModelToJson<models.ComfyJobSchema>(
        await models.ComfyJobModel.findOne({ momoJobId: job.id }).lean(),
      );

      const outputs = current.outputs.map((output) =>
        (isCurrentOutput(output) && fileIds.includes(String(output.fileId))) ||
        isDeletedOutput(output)
          ? { ...output, status: "ARCHIVED" as const }
          : output,
      );

      const updated = await actions.updateComfyJob({
        args: { id: current.id, updates: { outputs } },
      });
      if (!updated.success) throw new Error(updated.error);
    });
  });

const importOutputs = async (
  linkId: string,
  job: MomoJob,
  {
    isRequested,
    signal,
    withRetries,
  }: {
    isRequested: boolean;
    signal?: AbortSignal;
    withRetries: boolean;
  },
) =>
  await withResources([IMPORT_RESOURCE], 0, [serverShutdownSignal, signal], async () => {
    const link = leanModelToJson<models.ComfyJobSchema>(
      await models.ComfyJobModel.findById(linkId).lean(),
    );

    const pending = getJobOutputs(job).filter(
      (output) =>
        !link.outputs.some(
          (existing) =>
            isSameOutput(existing, output) &&
            (existing.status === "IMPORTED" ||
              (existing.status === "DELETED" && !isRequested) ||
              (existing.status === "ERROR" && !withRetries)),
        ),
    );
    if (!pending.length) return { errors: [], held: [], importedCount: 0 };

    const files = await comfyRequest<MomoJobFiles>(`/h3-library/jobs/${job.id}/files`);
    const released = files.outputs.filter((file) => file.released && file.md5);
    const holders = await findFilesByHash(released.map(({ md5 }) => md5));

    const errors: string[] = [];
    const held: string[] = [];
    let importedCount = 0;
    let metadata: Awaited<ReturnType<typeof getComfyMetadata>>;

    for (const output of pending) {
      signal?.throwIfAborted();

      const placeholder = released.find(
        (file) =>
          file.filename === output.filename &&
          file.subfolder === output.subfolder &&
          file.type === output.folder,
      );

      if (placeholder) {
        const holder = holders.get(placeholder.md5);

        held.push(
          holder
            ? `${output.filename} is in Medior as ${holder.originalName}.`
            : `${output.filename} was deleted from ComfyUI for a Medior file that's no longer in Medior.`,
        );
      } else {
        try {
          let fileId =
            output.kind === "stitched" ? await findImportedStitch(job.segment.group, output) : null;

          if (!fileId) {
            metadata ??= await getComfyMetadata(job.id);

            fileId = await importComfyFile(
              { filename: output.filename, subfolder: output.subfolder, type: output.folder },
              { ...metadata, tagIds: [] },
            );
          }

          await saveOutput(job.id, { ...output, fileId, status: "IMPORTED" });
          importedCount++;
        } catch (error) {
          const message = `Could not import ${output.filename} from ComfyUI: ${error.message}`;

          fileLog(`[ComfyUI] Importing ${output.filename} failed: ${error.message}`, {
            type: "error",
          });

          await saveOutput(job.id, { ...output, error: error.message, status: "ERROR" });
          await actions.recordNotification({ message, type: "error" });

          errors.push(message);
        }
      }
    }

    return { errors, held, importedCount };
  });

export const importComfyJobOutputs = async (
  job: MomoJob,
  {
    isRequested = false,
    signal,
    withRetries = isRequested,
  }: {
    isRequested?: boolean;
    signal?: AbortSignal;
    withRetries?: boolean;
  } = {},
) => {
  const link = await models.ComfyJobModel.findOne({ momoJobId: job.id })
    .select({ _id: 1, autoImport: 1 })
    .lean();

  if (link && (link.autoImport || isRequested))
    return await importOutputs(String(link._id), job, { isRequested, signal, withRetries });
  else if (!link && isRequested) {
    const created = await linkComfyJob({
      autoImport: false,
      momoJobId: job.id,
      name: job.title,
      segmentGroup: job.segment?.group,
    });

    return await importOutputs(created.id, job, { isRequested, signal, withRetries });
  } else return { errors: [], held: [], importedCount: 0 };
};

export const markComfyFilesDeleted = async (fileIds: string[]) => {
  const deletedIds = new Set(fileIds);

  const isDeletedOutput = (output: ComfyJobOutput) =>
    output.status === "IMPORTED" && !!output.fileId && deletedIds.has(String(output.fileId));

  const links = await models.ComfyJobModel.find({
    outputs: { $elemMatch: { fileId: { $in: objectIds(fileIds) }, status: "IMPORTED" } },
  })
    .select({ momoJobId: 1 })
    .lean();

  for (const { momoJobId } of links) {
    await withComfyLink(momoJobId, async () => {
      const link = leanModelToJson<models.ComfyJobSchema>(
        await models.ComfyJobModel.findOne({ momoJobId }).select({ outputs: 1 }).lean(),
      );

      const outputs = link.outputs.map((output) =>
        isDeletedOutput(output)
          ? { ...output, fileId: undefined, status: "DELETED" as const }
          : output,
      );

      const res = await actions.updateComfyJob({ args: { id: link.id, updates: { outputs } } });
      if (!res.success) throw new Error(res.error);
    });
  }
};

const DEFERRED_RETRY_MS = 60000;

const MATCH_RESOURCE = "comfyFiles";

const MD5_PATTERN = /^[0-9a-f]{32}$/;

const RELEASE_BATCH_SIZE = 512;

const RELEASE_RESOURCE = "comfyRelease";

type JobFile = MomoJobFiles["inputs" | "outputs"][number];

interface LinkedFile {
  file: JobFile;
  fileId: string;
}

const deferredJobs = new Map<string, MomoJob>();

const matchedStates = new Map<string, string>();

let deferredRetryTimer: ReturnType<typeof setTimeout> = null;

let isReleaseReady = false;

let matchPass = 0;

export const withComfyRelease = async <T>(run: () => Promise<T>) =>
  await withResources([RELEASE_RESOURCE], 0, [serverShutdownSignal], run);

const addReleasedHashes = async (hashes: string[]) =>
  await models.ComfyReleasedFileModel.bulkWrite(
    [...new Set(hashes)].map((hash) => ({
      updateOne: { filter: { hash }, update: { $setOnInsert: { hash } }, upsert: true },
    })),
  );

const syncReleasedHashes = async () =>
  await withComfyRelease(async () => {
    const { hashes } = await comfyRequest<{ hashes: string[] }>("/h3-library/files/released");

    await models.ComfyReleasedFileModel.deleteMany({ hash: { $nin: hashes } });

    if (hashes.length) await addReleasedHashes(hashes);
  });

const getMatchState = (job: MomoJob) =>
  JSON.stringify([
    job.revision,
    job.encoded,
    job.finalized,
    job.final_media,
    job.soundtrack,
    job.segment?.stitched,
  ]);

const findFilesByHash = async (hashes: string[]) => {
  const hashSet = new Set(hashes);

  const files = await models.FileModel.find({
    $or: ["hash", "originalHash", "previousHashes", "sourceHash"].map((field) => ({
      [field]: { $in: hashes, $type: "string" },
    })),
  })
    .select({ hash: 1, originalHash: 1, originalName: 1, previousHashes: 1, sourceHash: 1 })
    .lean();

  const byHash = new Map<string, (typeof files)[number]>();

  for (const file of files) {
    for (const hash of [
      file.hash,
      file.originalHash,
      file.sourceHash,
      ...(file.previousHashes ?? []),
    ])
      if (hashSet.has(hash) && (!byHash.has(hash) || file.hash === hash)) byHash.set(hash, file);
  }

  return byHash;
};

const linkMatchedFiles = async (
  job: MomoJob,
  files: MomoJobFiles,
  mediorFiles: Awaited<ReturnType<typeof findFilesByHash>>,
) =>
  await withComfyLink(job.id, async () => {
    const link = leanModelToJson<models.ComfyJobSchema>(
      await models.ComfyJobModel.findOne({ momoJobId: job.id }).lean(),
    );

    const linked: LinkedFile[] = [];
    let inputs = link?.inputs ?? [];
    let isChanged = false;
    let outputs = link?.outputs ?? [];

    for (const input of files.inputs) {
      const file = mediorFiles.get(input.md5);
      if (!file) continue;

      const existing = inputs.find((current) => current.fieldId === input.field_id);

      if (existing?.value === input.value)
        linked.push({ file: input, fileId: String(existing.fileId) });
      else {
        inputs = [
          ...inputs.filter((current) => current !== existing),
          {
            fieldId: input.field_id,
            fileId: String(file._id),
            kind: input.kind,
            label: input.label,
            value: input.value,
          },
        ];
        isChanged = true;

        linked.push({ file: input, fileId: String(file._id) });
      }
    }

    for (const output of files.outputs) {
      const file = mediorFiles.get(output.md5);
      if (!file) continue;

      const matched: ComfyJobOutput = {
        fileId: String(file._id),
        filename: output.filename,
        folder: output.type,
        kind: output.kind,
        revision: files.revision,
        status: "IMPORTED",
        subfolder: output.subfolder,
        track: output.track,
      };

      const existing = outputs.find((current) => isSameOutput(current, matched));

      if (existing?.status === "ARCHIVED") continue;
      else if (existing?.status === "IMPORTED")
        linked.push({ file: output, fileId: String(existing.fileId) });
      else {
        outputs = [...outputs.filter((current) => current !== existing), matched];
        isChanged = true;

        linked.push({ file: output, fileId: matched.fileId });
      }
    }

    if (isChanged && link) await updateComfyJobLink(job.id, { inputs, outputs });
    else if (isChanged)
      await createOrExtendLink({
        autoImport: false,
        inputs,
        momoJobId: job.id,
        name: job.title,
        outputs,
        segmentGroup: job.segment?.group,
      });

    return linked;
  });

const releaseLinkedFiles = async (job: MomoJob, linked: LinkedFile[]) =>
  await withComfyRelease(async () => {
    const mediorFiles = await models.FileModel.find({
      _id: { $in: objectIds(linked.map(({ fileId }) => fileId)) },
    })
      .select({ hash: 1, path: 1 })
      .lean();

    const mediorFilesById = new Map(mediorFiles.map((file) => [String(file._id), file]));
    const releasable: JobFile[] = [];

    for (const { file, fileId } of linked) {
      const mediorFile = mediorFilesById.get(fileId);

      if (
        !file.released &&
        mediorFile?.hash === file.md5 &&
        !getIsLinkedPath(mediorFile.path) &&
        (await checkFileExists(mediorFile.path))
      )
        releasable.push(file);
    }

    if (!releasable.length) {
      deferredJobs.delete(job.id);
      return;
    }

    await addReleasedHashes(releasable.map((file) => file.md5));

    for (const chunk of chunkArray(releasable, RELEASE_BATCH_SIZE)) {
      const res = await comfyFetch("/h3-library/files/release", {
        body: {
          files: chunk.map((file) => ({
            filename: file.filename,
            md5: file.md5,
            subfolder: file.subfolder,
            type: file.type,
          })),
        },
      });

      if (res.status === 409) {
        deferredJobs.set(job.id, job);
        scheduleDeferredRetry();
        return;
      } else if (!res.ok)
        throw new Error(
          `ComfyUI answered the deletion of ${job.title}'s files with HTTP ${res.status}.`,
        );
    }

    deferredJobs.delete(job.id);
  });

const matchComfyJobFiles = async (job: MomoJob) =>
  await withResources([MATCH_RESOURCE], 0, [serverShutdownSignal], async () => {
    const files = await comfyRequest<MomoJobFiles>(`/h3-library/jobs/${job.id}/files`);
    const jobFiles: JobFile[] = [...files.inputs, ...files.outputs];

    const hashes = [...new Set(jobFiles.map((file) => file.md5).filter(Boolean))];
    const mediorFiles: Awaited<ReturnType<typeof findFilesByHash>> = hashes.length
      ? await findFilesByHash(hashes)
      : new Map();

    if (mediorFiles.size) {
      const linked = await linkMatchedFiles(job, files, mediorFiles);

      if (isReleaseReady && linked.length) await releaseLinkedFiles(job, linked);
    }

    const external = jobFiles.filter(
      (file) => file.md5 && !file.released && !mediorFiles.has(file.md5),
    );

    return { external, files };
  });

const tryMatchComfyJobFiles = async (job: MomoJob) => {
  try {
    await matchComfyJobFiles(job);
    return true;
  } catch (error) {
    fileLog(`[ComfyUI] Matching the files of ${job.title} with Medior's failed: ${error.message}`, {
      type: "error",
    });
    return false;
  }
};

const matchUpdatedComfyJob = async (job: MomoJob) => {
  const state = getMatchState(job);

  if (matchedStates.get(job.id) !== state && (await tryMatchComfyJobFiles(job)))
    matchedStates.set(job.id, state);
};

const matchDeferredComfyJobs = async () => {
  const jobs = [...deferredJobs.values()];

  deferredJobs.clear();

  for (const job of jobs) await tryMatchComfyJobFiles(job);
};

const scheduleDeferredRetry = () => {
  if (deferredRetryTimer) return;

  deferredRetryTimer = setTimeout(() => {
    deferredRetryTimer = null;
    matchDeferredComfyJobs();
  }, DEFERRED_RETRY_MS);
};

const listAllComfyJobs = async () => {
  const { kinds } = await comfyRequest<{ kinds: MomoKind[] }>("/h3-library/kinds");
  const jobs: MomoJob[] = [];

  for (const kind of kinds) {
    for (const filter of ["all", "archived"] as const) {
      let offset = 0;
      let total = 1;

      while (offset < total) {
        const page = await comfyRequest<MomoJobPage>("/h3-library/jobs/query", {
          body: { filter, kind: kind.id, limit: 50, offset, tab: "all" },
        });

        jobs.push(...page.jobs);
        offset += page.jobs.length;
        total = page.jobs.length ? page.total : 0;
      }
    }
  }

  return jobs;
};

const matchAllComfyJobFiles = async () => {
  const pass = ++matchPass;

  deferredJobs.clear();
  isReleaseReady = false;

  try {
    await syncReleasedHashes();
  } catch (error) {
    fileLog(`[ComfyUI] Reading what momo-minimax deleted failed: ${error.message}`, {
      type: "error",
    });
  }

  if (getIsComfyLocal()) {
    try {
      await comfyRequest("/h3-library/medior", {
        body: { key: getInstanceKey(), port: getConfig().ports.server },
      });
      isReleaseReady = true;
    } catch (error) {
      fileLog(`[ComfyUI] Telling momo-minimax Medior's API port and key failed: ${error.message}`, {
        type: "error",
      });
    }
  }

  for (const job of await listAllComfyJobs()) {
    if (pass !== matchPass) break;

    if (await tryMatchComfyJobFiles(job)) matchedStates.set(job.id, getMatchState(job));
  }
};

const getLastComfyHashes = async (files: { hash: string; id: string }[]) => {
  const holders = await models.FileModel.find({ hash: { $in: files.map((file) => file.hash) } })
    .select({ hash: 1 })
    .lean();

  const fileIds = new Set(files.map((file) => file.id));
  const currentFiles = new Set(holders.map((holder) => `${holder._id}:${holder.hash}`));

  const heldHashes = new Set(
    holders.filter((holder) => !fileIds.has(String(holder._id))).map((holder) => holder.hash),
  );

  return [
    ...new Set(
      files
        .filter(
          (file) =>
            MD5_PATTERN.test(file.hash) &&
            currentFiles.has(`${file.id}:${file.hash}`) &&
            !heldHashes.has(file.hash),
        )
        .map((file) => file.hash),
    ),
  ];
};

const getReleasedHashes = async (hashes: string[]) =>
  (
    await models.ComfyReleasedFileModel.find({ hash: { $in: hashes } })
      .select({ hash: 1 })
      .lean()
  ).map((file) => file.hash);

export const restoreComfyFiles = async (files: { hash: string; id: string }[]) => {
  const hashes = await getLastComfyHashes(files);

  if (!hashes.length) return;
  else if (getComfyStatus().isConnected) {
    for (const hash of await getReleasedHashes(hashes)) {
      await comfyRequest("/h3-library/files/restore", { body: { hashes: [hash] } });
      await models.ComfyReleasedFileModel.deleteOne({ hash });
    }
  } else if ((await getReleasedHashes(hashes)).length)
    throw new Error("Connect to ComfyUI first so it can copy back the files it deleted.");
};

export const getIsComfyRestoreBlocked = async (files: { hash: string; id: string }[]) =>
  !getComfyStatus().isConnected &&
  !!(await getReleasedHashes(await getLastComfyHashes(files))).length;

export const importComfyJobInput = async (job: MomoJob, media: MomoMediaReference) => {
  await withResources(
    [IMPORT_RESOURCE],
    0,
    [serverShutdownSignal],
    async () => await importComfyFile(media, { tagIds: [] }),
  );

  await matchComfyJobFiles(job);
};

const importExternalJobFiles = async (job: MomoJob, signal: AbortSignal) => {
  const { external } = await matchComfyJobFiles(job);
  if (!external.length) return { errors: [], importedCount: 0 };

  const inputs = external.filter((file) => "field_id" in file);
  const importedHashes = new Set<string>();
  let errors: string[] = [];
  let importedCount = 0;

  for (const input of inputs) {
    signal.throwIfAborted();

    if (importedHashes.has(input.md5)) continue;

    await withResources(
      [IMPORT_RESOURCE],
      0,
      [serverShutdownSignal, signal],
      async () =>
        await importComfyFile(
          { filename: input.filename, subfolder: input.subfolder, type: input.type },
          { tagIds: [] },
        ),
    );

    importedHashes.add(input.md5);
    importedCount++;
  }

  signal.throwIfAborted();

  if (external.length > inputs.length) {
    const outputs = await importComfyJobOutputs(job, { isRequested: true, signal });

    errors = outputs.errors;
    importedCount += outputs.importedCount;
  }

  await matchComfyJobFiles(job);

  return { errors, importedCount };
};

export const importExternalComfyFiles = async (job: Job) => {
  const momoJobs = await listAllComfyJobs();
  let importedCount = 0;

  job.add([], momoJobs.length);

  for (const momoJob of momoJobs) {
    job.signal.throwIfAborted();
    job.report({ item: momoJob.title });

    try {
      const imported = await importExternalJobFiles(momoJob, job.signal);

      for (const error of imported.errors) job.addFailure(error);
      importedCount += imported.importedCount;
    } catch (error) {
      if (job.signal.aborted) throw error;

      job.addFailure(error.message);
    }

    job.complete([], 1);
    job.report({ message: `${getCountLabel(importedCount, "file")} imported` });
  }
};

export const listSelectedMomoJobs = async (ids: string[], kind: MomoKindId) =>
  (
    await comfyRequest<MomoJobPage>("/h3-library/jobs/query", {
      body: { filter: "selected", ids, kind, limit: 50, tab: "all" },
    })
  ).jobs;

export const listComfyJobsById = async (ids: string[]) => {
  const { kinds } = await comfyRequest<{ kinds: MomoKind[] }>("/h3-library/kinds");
  const jobs: MomoJob[] = [];

  for (const chunk of chunkArray(ids, 50)) {
    for (const kind of kinds) jobs.push(...(await listSelectedMomoJobs(chunk, kind.id)));
  }

  return jobs;
};

const clearArchiveRequest = async (momoJobId: string) =>
  await models.ComfyJobModel.updateOne({ momoJobId }, { $set: { isArchiveRequested: false } });

const archiveRequestedJob = async (job: MomoJob) => {
  if (Object.keys(job.active).length) return;

  const link = await models.ComfyJobModel.findOne({ momoJobId: job.id })
    .select({ outputs: 1 })
    .lean();

  const finals = (link?.outputs ?? []).filter(
    (output) => output.kind === "final" && output.revision === job.revision,
  );
  const fileIds = [
    ...new Set(
      finals
        .filter((output) => output.status === "IMPORTED" && output.fileId)
        .map((output) => String(output.fileId)),
    ),
  ];

  const keptCount = fileIds.length
    ? await models.FileModel.countDocuments({
        _id: { $in: objectIds(fileIds) },
        isArchived: { $ne: true },
      })
    : 0;

  const isWanted =
    !job.archived &&
    job.finalized &&
    (finals.some((output) => output.status === "DELETED") || keptCount < fileIds.length);

  if (isWanted)
    await comfyRequest(`/h3-library/jobs/${job.id}/archive`, {
      body: { archived: true, expected_revision: job.revision },
    });

  await clearArchiveRequest(job.id);
};

const archiveRequestedJobs = async (jobs: MomoJob[]) => {
  for (const job of jobs) {
    try {
      await archiveRequestedJob(job);
    } catch (error) {
      fileLog(`[ComfyUI] Archiving ${job.title} with its output failed: ${error.message}`, {
        type: "error",
      });
    }
  }
};

export const requestComfyJobArchives = async (fileIds: string[]) => {
  try {
    const links = await models.ComfyJobModel.find({
      dateDeleted: null,
      outputs: {
        $elemMatch: { fileId: { $in: objectIds(fileIds) }, kind: "final", status: "IMPORTED" },
      },
    })
      .select({ momoJobId: 1 })
      .lean();
    if (!links.length) return;

    await models.ComfyJobModel.updateMany(
      { _id: { $in: links.map(({ _id }) => _id) } },
      { $set: { isArchiveRequested: true } },
    );

    if (getComfyStatus().isConnected)
      await archiveRequestedJobs(await listComfyJobsById(links.map(({ momoJobId }) => momoJobId)));
  } catch (error) {
    fileLog(`[ComfyUI] Archiving the jobs of archived outputs failed: ${error.message}`, {
      type: "error",
    });
  }
};

const catchUpComfyJobs = async () => {
  const links = await models.ComfyJobModel.find({
    $or: [{ autoImport: true }, { isArchiveRequested: true }, { "outputs.status": "IMPORTED" }],
    dateDeleted: null,
  })
    .select({ isArchiveRequested: 1, momoJobId: 1 })
    .lean();

  const ids = links.map((link) => link.momoJobId);
  const requestedIds = new Set(
    links.filter((link) => link.isArchiveRequested).map((link) => link.momoJobId),
  );
  const jobs = await listComfyJobsById(ids);
  const listed = new Set(jobs.map((job) => job.id));

  for (const job of jobs) {
    try {
      if (job.archived) await archiveComfyJobOutputs(job);
      else if (job.finalized) await importComfyJobOutputs(job, { withRetries: true });
    } catch (error) {
      fileLog(`[ComfyUI] Catching up on ${job.title} failed: ${error.message}`, { type: "error" });
    }
  }

  await archiveRequestedJobs(jobs.filter((job) => requestedIds.has(job.id)));

  for (const id of ids.filter((jobId) => !listed.has(jobId))) {
    const res = await comfyFetch(`/h3-library/jobs/${id}/position`);
    if (res.status === 404) await markComfyJobDeleted(id);
  }
};

export const startComfyJobImports = () => {
  onComfyEvents({
    onConnected: () => {
      (async () => {
        try {
          await catchUpComfyJobs();
        } catch (error) {
          fileLog(`[ComfyUI] Catching up on linked jobs failed: ${error.message}`, {
            type: "error",
          });
        }

        try {
          await matchAllComfyJobFiles();
        } catch (error) {
          fileLog(`[ComfyUI] Matching ComfyUI's files with Medior's failed: ${error.message}`, {
            type: "error",
          });
        }
      })();
    },
    onLibraryUpdate: (update) => {
      (async () => {
        try {
          if (update.action === "delete") {
            deferredJobs.delete(update.job_id);
            matchedStates.delete(update.job_id);

            await markComfyJobDeleted(update.job_id);
          } else if (update.job) {
            if (update.job.archived) await archiveComfyJobOutputs(update.job);
            else if (update.job.finalized) await importComfyJobOutputs(update.job);

            if (
              !Object.keys(update.job.active).length &&
              (await models.ComfyJobModel.exists({
                isArchiveRequested: true,
                momoJobId: update.job.id,
              }))
            )
              await archiveRequestedJobs([update.job]);

            await matchUpdatedComfyJob(update.job);
          }
        } catch (error) {
          fileLog(
            `[ComfyUI] Following ${update.reason} of job ${update.job_id} failed: ${error.message}`,
            {
              type: "error",
            },
          );
        }
      })();
    },
    onQueueUpdate: (update) => {
      if (update.dispatch.active || !deferredJobs.size) return;

      matchDeferredComfyJobs();
    },
  });
};
