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
  getDiffusionLoraTagLabel,
  getDiffusionModelTagLabel,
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

/** Held while importing outputs, so one is imported at a time. */
const IMPORT_RESOURCE = "comfyOutputs";

/** Runs a read and write of the job's link while no other change to it is made, so changes to its inputs and outputs never undo each other; it holds the link only for those database calls, so no import waits behind it. */
const withComfyLink = async <T>(momoJobId: string, run: () => Promise<T>) =>
  await withResources([`comfyLink:${momoJobId}`], 0, [serverShutdownSignal], run);

/** Outputs download here, outside file storage and scratch, which imports treat as their own, in a folder of the instance's own. */
const OUTPUT_FOLDER = getInstanceTempPath("medior-comfy-outputs");

/* -------------------------------------------------------------------------- */
/*                                    LINKS                                   */
/* -------------------------------------------------------------------------- */
type LinkFields = Pick<
  models.ComfyJobSchema,
  "autoImport" | "characterPresetId" | "momoJobId" | "name" | "segmentGroup"
> & {
  inputs?: ComfyJobInput[];
  outputs?: ComfyJobOutput[];
};

/**
 * Creates the job's link, or adds to the link the job already has, such as one matching made meanwhile: imports turn on when asked for, the character preset given replaces the link's, and the inputs and outputs given replace those for the same field or file.
 * Callers run it within withComfyLink, as every change to a link's inputs and outputs runs, so none undoes another.
 */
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

/** Links a job to Medior, with the Medior files it takes as inputs and those its outputs already are, adding to its link when it already has one. */
export const linkComfyJob = async (fields: LinkFields) => {
  const link = await withComfyLink(fields.momoJobId, async () => await createOrExtendLink(fields));

  if (fields.inputs?.length) await tagComfyInputs();

  return link;
};

/** Updates the job's link when it has one, saying whether it did; callers changing its inputs or outputs run it within withComfyLink. */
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

/** Which of the files a job takes as a video input, cut as a clip or sent whole, which can be sent again as they are. */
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

/** Marks a job deleted from ComfyUI, keeping its link so its imported files still show what made them. */
export const markComfyJobDeleted = async (momoJobId: string) =>
  await updateComfyJobLink(momoJobId, { dateDeleted: dayjs().toISOString() });

/**
 * Replaces the job's character preset and the Medior files it takes as inputs, each when given, linking the job first when it isn't, without importing its outputs.
 * An input that keeps its file keeps whether it was tagged.
 */
export const setComfyJobLink = async (
  job: MomoJob,
  { characterPresetId, inputs }: { characterPresetId?: string; inputs?: ComfyJobInput[] },
) => {
  await withComfyLink(job.id, async () => {
    const link = await models.ComfyJobModel.findOne({ momoJobId: job.id })
      .select({ inputs: 1 })
      .lean();

    const recorded = inputs?.map((input) => {
      const existing = link?.inputs.find(
        (current) =>
          current.fieldId === input.fieldId &&
          current.value === input.value &&
          String(current.fileId) === String(input.fileId),
      );

      return { ...input, isTagged: existing?.isTagged };
    });

    const updates = {
      ...(characterPresetId !== undefined && { characterPresetId }),
      ...(recorded && { inputs: recorded }),
      name: job.title,
    };

    if (!(await updateComfyJobLink(job.id, updates)))
      await createOrExtendLink({
        autoImport: false,
        characterPresetId,
        inputs: recorded,
        momoJobId: job.id,
        name: job.title,
      });
  });

  if (inputs) await tagComfyInputs();
};

/* -------------------------------------------------------------------------- */
/*                                   OUTPUTS                                  */
/* -------------------------------------------------------------------------- */
/** Outputs are the same file when they're the same kind of output in the same place, whichever revision saved them. */
const isSameOutput = (a: ComfyJobOutput, b: ComfyJobOutput) =>
  a.kind === b.kind &&
  a.filename === b.filename &&
  a.subfolder === b.subfolder &&
  a.folder === b.folder;

/** A finalized job's videos: the one it saved, or for a job that offers both soundtracks, each video by the soundtrack it holds, and the video stitched from its split. */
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
  } else if (job.finalized && job.final_media?.kind === "video")
    outputs.push(makeOutput(job.final_media, "final"));

  if (job.segment?.stitched) outputs.push(makeOutput(job.segment.stitched, "stitched"));

  return outputs;
};

/** The prompt and workflow the job runs, which outputs keep since ComfyUI may save them without either. */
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

/**
 * The tags an output gets: its input files' tags, and a tag for each model and LoRA its job uses, under the import's Diffusion labels.
 * The models and LoRAs are the ones the Manager's cards list: the Overlay only with Hybrid on, and LoRAs with a file and a nonzero strength.
 */
const getOutputTagIds = async (link: models.ComfyJobSchema, job: MomoJob) => {
  const inputFiles = await models.FileModel.find({
    _id: { $in: objectIds(link.inputs.map((input) => String(input.fileId))) },
  })
    .select({ tagIds: 1 })
    .lean();

  const tagIds = new Set(inputFiles.flatMap((file) => file.tagIds.map(String)));
  const { labelDiff, labelDiffLora, labelDiffModel } = getConfig().imports;
  const settings = job.summary.settings ?? {};

  const modelNames = [
    settings.base_model ?? settings.unet_name,
    settings.hybrid === false ? null : settings.overlay_model,
  ].filter(Boolean);

  const loraNames = (settings.loras ?? [])
    .filter((lora) => lora.name && lora.name !== "None" && lora.strength !== 0)
    .map((lora) => lora.name);

  for (const [names, parentLabel, getLabel] of [
    [modelNames, labelDiffModel, getDiffusionModelTagLabel],
    [loraNames, labelDiffLora, getDiffusionLoraTagLabel],
  ] as const) {
    if (!names.length) continue;

    const parent = await actions.upsertTag({ label: parentLabel, parentLabels: [labelDiff] });
    if (!parent.success) throw new Error(parent.error);

    for (const name of new Set(names)) {
      const tag = await actions.upsertTag({
        label: getLabel(name),
        parentLabels: [parentLabel],
        withRegEx: true,
      });
      if (!tag.success) throw new Error(tag.error);

      tagIds.add(tag.data.id);
    }
  }

  return [...tagIds];
};

/** Removes a download that no import's saved operation or cleanup uses, since nothing else reads it; one that can't be removed is logged and left for the next start. */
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

/** Removes the downloads that failed or interrupted imports left when the server starts, before any import runs, keeping those an unfinished import still uses. */
export const clearComfyOutputs = async () => {
  try {
    if (!(await checkFileExists(OUTPUT_FOLDER))) return;

    for (const name of await fs.readdir(OUTPUT_FOLDER))
      await removeUnusedDownload(path.join(OUTPUT_FOLDER, name));
  } catch (error) {
    fileLog(`[ComfyUI] Couldn't clear ${OUTPUT_FOLDER}: ${error.message}`, { type: "error" });
  }
};

/**
 * Downloads a file from ComfyUI's folders and imports it into Medior, returning its file's ID; the importer owns the download's cleanup and recovery once it's submitted.
 * A download the import didn't keep is removed, unless the importer saved it for recovery or cleanup.
 */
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

/** Imports a clip Clip From File cut into ComfyUI's input folder, one import at a time as outputs are, returning its file's ID. */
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

/** A stitch already imported for another segment of the split, which every segment links to the same file. */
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

/** Records an output on the job's link in place of its earlier record. */
const saveOutput = async (momoJobId: string, output: ComfyJobOutput) =>
  await withComfyLink(momoJobId, async () => {
    const link = leanModelToJson<models.ComfyJobSchema>(
      await models.ComfyJobModel.findOne({ momoJobId }).select({ outputs: 1 }).lean(),
    );
    const outputs = [...link.outputs.filter((existing) => !isSameOutput(existing, output)), output];

    const res = await actions.updateComfyJob({ args: { id: link.id, updates: { outputs } } });
    if (!res.success) throw new Error(res.error);
  });

/**
 * Archives the Medior files imported from an archived job's videos: those its current revision finalized, not a stitch the other segments share.
 * Each output is marked archived, so a file unarchived in Medior afterward stays in the library.
 * Videos deleted from Medior are marked archived too, since archiving deleted them from ComfyUI, so a video Finalize saves again under the same name still imports.
 * It waits for a running import, so a video imported while the job was archived is archived with the rest.
 */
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

/**
 * Imports the job's videos its link hasn't imported yet, one at a time, recording each one's file or why it failed; failed ones are tried again only on retries, and ones deleted from Medior only when asked to.
 * A video momo-minimax deleted because Medior holds identical content is skipped, since ComfyUI holds only its empty placeholder, and named with the Medior file that holds it.
 * Returns how many it imported, the videos it skipped as held, and why each failed one did.
 */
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
    let prepared: { metadata: Awaited<ReturnType<typeof getComfyMetadata>>; tagIds: string[] };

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
            prepared ??= {
              metadata: await getComfyMetadata(job.id),
              tagIds: await getOutputTagIds(link, job),
            };

            fileId = await importComfyFile(
              { filename: output.filename, subfolder: output.subfolder, type: output.folder },
              { ...prepared.metadata, tagIds: prepared.tagIds },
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

/**
 * Imports a finalized job's videos when its link imports automatically, or when asked to, linking the job first when it isn't.
 * Asking to import also tries failed videos again, as catching up does, and brings back videos deleted from Medior. Returns how many it imported and why each failed one did.
 */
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

/**
 * Marks the videos that links record as imported into the Medior files as deleted with them, so automatic imports leave those videos out and the job's card offers to import them again.
 * An archived job's outputs stay archived, since archiving deleted them from ComfyUI, so a video Finalize saves again under the same name still imports.
 */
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

/* -------------------------------------------------------------------------- */
/*                                    FILES                                   */
/* -------------------------------------------------------------------------- */
/** How long jobs whose files waited for momo-minimax's queue wait before they're matched again, when no idle queue update comes first. */
const DEFERRED_RETRY_MS = 60000;

/** Held while matching a job's files, so momo-minimax hashes one job's files at a time. */
const MATCH_RESOURCE = "comfyFiles";

/** Medior's file hashes are MD5s, which momo-minimax keeps the files it deleted by. */
const MD5_PATTERN = /^[0-9a-f]{32}$/;

/** The most files momo-minimax deletes in one request. */
const RELEASE_BATCH_SIZE = 512;

/** Held while momo-minimax deletes files Medior holds and while Medior deletes its own, so neither deletes the last copy of a file. */
const RELEASE_RESOURCE = "comfyRelease";

/** A file in ComfyUI's folders that a job loads or saved. */
type JobFile = MomoJobFiles["inputs" | "outputs"][number];

/** A job's file the link records, with the Medior file it records it as. */
interface LinkedFile {
  file: JobFile;
  fileId: string;
}

/** Jobs whose files momo-minimax couldn't delete while work ran, matched again once its queue is idle or after a while. */
const deferredJobs = new Map<string, MomoJob>();

/** What each job's files were last matched at, so updates that change none of them match nothing. */
const matchedStates = new Map<string, string>();

let deferredRetryTimer: ReturnType<typeof setTimeout> = null;

/** Whether momo-minimax can copy files back from Medior on this connection, which needs ComfyUI on this machine and the API's port. */
let isReleaseReady = false;

/** Each connection's pass over every job, which a newer connection's pass replaces. */
let matchPass = 0;

/** Runs work while no file is being deleted from ComfyUI's folders or from Medior's. */
export const withComfyRelease = async <T>(run: () => Promise<T>) =>
  await withResources([RELEASE_RESOURCE], 0, [serverShutdownSignal], run);

/** Records content momo-minimax is about to be asked to delete copies of, before it's asked, so the record never misses a deleted copy. */
const addReleasedHashes = async (hashes: string[]) =>
  await models.ComfyReleasedFileModel.bulkWrite(
    [...new Set(hashes)].map((hash) => ({
      updateOne: { filter: { hash }, update: { $setOnInsert: { hash } }, upsert: true },
    })),
  );

/** Replaces the recorded content with momo-minimax's own list of what it deleted copies of, which catches up with files it wrote back by itself. */
const syncReleasedHashes = async () =>
  await withComfyRelease(async () => {
    const { hashes } = await comfyRequest<{ hashes: string[] }>("/h3-library/files/released");

    await models.ComfyReleasedFileModel.deleteMany({ hash: { $nin: hashes } });

    if (hashes.length) await addReleasedHashes(hashes);
  });

/** The Diff: Input tag, under the Diffusion tag. */
const getInputTag = async () => {
  const { labelDiff, labelDiffInput } = getConfig().imports;

  const res = await actions.upsertTag({ label: labelDiffInput, parentLabels: [labelDiff] });
  if (!res.success) throw new Error(res.error);

  return res.data;
};

/**
 * Gives the Medior files jobs take as inputs the Diff: Input tag, once for each input a link records, so a tag removed by hand stays removed.
 * A failure is logged, since the inputs are recorded either way.
 */
export const tagComfyInputs = async () => {
  try {
    const links = await models.ComfyJobModel.find({
      inputs: { $elemMatch: { isTagged: { $ne: true } } },
    })
      .select({ inputs: 1, momoJobId: 1 })
      .lean();

    const fileIds = [
      ...new Set(
        links.flatMap((link) =>
          link.inputs.filter((input) => !input.isTagged).map((input) => String(input.fileId)),
        ),
      ),
    ];
    if (!fileIds.length) return;

    const tag = await getInputTag();

    const untagged = await models.FileModel.find({
      _id: { $in: objectIds(fileIds) },
      tagIds: { $ne: tag.id },
    })
      .select({ _id: 1 })
      .lean();

    if (untagged.length) {
      const res = await actions.editFileTags({
        addedTagIds: [tag.id],
        fileIds: untagged.map((file) => String(file._id)),
      });
      if (!res.success) throw new Error(res.error);
    }

    // Each link is marked within its lock, so a change to its inputs saved meanwhile can't put back an untagged input.
    for (const link of links)
      await withComfyLink(
        link.momoJobId,
        async () =>
          await models.ComfyJobModel.updateOne(
            { _id: link._id },
            { $set: { "inputs.$[input].isTagged": true } },
            { arrayFilters: [{ "input.fileId": { $in: objectIds(fileIds) } }] },
          ),
      );
  } catch (error) {
    fileLog(`[ComfyUI] Tagging jobs' input files failed: ${error.message}`, { type: "error" });
  }
};

/** What a job's files follow: its revision, which its inputs come with, its Encode, which deleting the files it loads waits for, and the videos it shows. */
const getMatchState = (job: MomoJob) =>
  JSON.stringify([
    job.revision,
    job.encoded,
    job.finalized,
    job.final_media,
    job.soundtrack,
    job.segment?.stitched,
  ]);

/** The Medior files holding each MD5, now or as an earlier version of their content, preferring a file whose content has it now. */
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

/**
 * Records the job's files Medior holds on its link: each input as the Medior file it takes, and each video as imported as the Medior file, linking the job first when it isn't, without importing anything.
 * Returns the files the link now records, with the Medior file it records each as, and whether it changed.
 */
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

    // An input the link records for the same value keeps its file, such as the clip Medior sent; one for a value the job no longer takes is replaced.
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

      // An archived output's Medior file was archived with its job, so it's left as it is.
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

    return { isChanged, linked };
  });

/**
 * Has momo-minimax delete the linked files whose Medior file, as the link records it, is identical and on disk, checked while no Medior file can be deleted.
 * Their content is recorded before momo-minimax is asked, so no Medior file with it is deleted or replaced without the copy being written back, even if Medior stops meanwhile; content momo-minimax kept stays recorded until the next connection's list replaces the record.
 * While work runs, momo-minimax deletes nothing, so the job is matched again later.
 */
const releaseLinkedFiles = async (job: MomoJob, linked: LinkedFile[]) =>
  await withComfyRelease(async () => {
    const mediorFiles = await models.FileModel.find({
      _id: { $in: objectIds(linked.map(({ fileId }) => fileId)) },
    })
      .select({ hash: 1, path: 1 })
      .lean();

    const mediorFilesById = new Map(mediorFiles.map((file) => [String(file._id), file]));
    const releasable: JobFile[] = [];

    // A Medior file in a linked folder is held in place, so it can be the very file ComfyUI's copy is, which emptying would empty too.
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

/**
 * Links the job's files Medior holds, then has momo-minimax delete those Medior holds identical copies of, which it copies back from Medior before reading them again.
 * Returns the job's files and those no Medior file holds.
 */
const matchComfyJobFiles = async (job: MomoJob) =>
  await withResources([MATCH_RESOURCE], 0, [serverShutdownSignal], async () => {
    const files = await comfyRequest<MomoJobFiles>(`/h3-library/jobs/${job.id}/files`);
    const jobFiles: JobFile[] = [...files.inputs, ...files.outputs];

    const hashes = [...new Set(jobFiles.map((file) => file.md5).filter(Boolean))];
    const mediorFiles: Awaited<ReturnType<typeof findFilesByHash>> = hashes.length
      ? await findFilesByHash(hashes)
      : new Map();

    if (mediorFiles.size) {
      const { isChanged, linked } = await linkMatchedFiles(job, files, mediorFiles);

      if (isChanged) await tagComfyInputs();

      if (isReleaseReady && linked.length) await releaseLinkedFiles(job, linked);
    }

    const external = jobFiles.filter(
      (file) => file.md5 && !file.released && !mediorFiles.has(file.md5),
    );

    return { external, files };
  });

/** Matches a job's files, logging a failure so the jobs after it are still matched, and says whether it matched them. */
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

/** Matches a job's files after an update that changed what they follow. */
const matchUpdatedComfyJob = async (job: MomoJob) => {
  const state = getMatchState(job);

  if (matchedStates.get(job.id) !== state && (await tryMatchComfyJobFiles(job)))
    matchedStates.set(job.id, state);
};

/** Matches the jobs whose files waited for momo-minimax's queue again, one at a time. */
const matchDeferredComfyJobs = async () => {
  const jobs = [...deferredJobs.values()];

  deferredJobs.clear();

  for (const job of jobs) await tryMatchComfyJobFiles(job);
};

/** Matches the waiting jobs again after a while, since ComfyUI's own queue emptying sends momo-minimax no queue update. */
const scheduleDeferredRetry = () => {
  if (deferredRetryTimer) return;

  deferredRetryTimer = setTimeout(() => {
    deferredRetryTimer = null;
    matchDeferredComfyJobs();
  }, DEFERRED_RETRY_MS);
};

/** Every job of every kind, archived ones too. */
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

/**
 * Takes momo-minimax's list of the content it deleted copies of and tells it the API's port and the key the API requires when ComfyUI runs on this machine, then matches every job's files one job at a time, until a newer connection's pass replaces it.
 * Without them, files are still linked but none is deleted from ComfyUI's folders.
 */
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

/**
 * The content of the files that no other Medior file holds, among the files whose records still have it, since momo-minimax finds Medior's copy by it.
 * A copy another Medior file also holds can still be written back from that file.
 */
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

/** Which of the content momo-minimax is recorded to have deleted copies of. */
const getReleasedHashes = async (hashes: string[]) =>
  (
    await models.ComfyReleasedFileModel.find({ hash: { $in: hashes } })
      .select({ hash: 1 })
      .lean()
  ).map((file) => file.hash);

/**
 * Has momo-minimax copy back the files it deleted because Medior held identical copies, before the last Medior files with their content are deleted or replaced.
 * Without a connection, files with content momo-minimax deleted copies of are kept, and callers that can wait check getIsComfyRestoreBlocked first.
 * Callers run it and change the records within withComfyRelease, so momo-minimax deletes nothing in between.
 */
export const restoreComfyFiles = async (files: { hash: string; id: string }[]) => {
  const hashes = await getLastComfyHashes(files);

  if (!hashes.length) return;
  else if (getComfyStatus().isConnected) {
    // Each content is copied back in its own request, so every answer comes well within fetch's wait even when momo-minimax copies back large videos.
    for (const hash of await getReleasedHashes(hashes)) {
      await comfyRequest("/h3-library/files/restore", { body: { hashes: [hash] } });
      await models.ComfyReleasedFileModel.deleteOne({ hash });
    }
  } else if ((await getReleasedHashes(hashes)).length)
    throw new Error("Connect to ComfyUI first so it can copy back the files it deleted.");
};

/** Whether the files can't be deleted or replaced now: ComfyUI isn't connected, and momo-minimax deleted a copy of content that no other Medior file holds. */
export const getIsComfyRestoreBlocked = async (files: { hash: string; id: string }[]) =>
  !getComfyStatus().isConnected &&
  !!(await getReleasedHashes(await getLastComfyHashes(files))).length;

/* -------------------------------------------------------------------------- */
/*                                 IMPORT ALL                                 */
/* -------------------------------------------------------------------------- */
/** The tags an imported input takes: Diff: Input, and the tags of the job's inputs already in Medior, such as the character's. */
const getInputImportTagIds = async (jobId: string) => {
  const link = await models.ComfyJobModel.findOne({ momoJobId: jobId })
    .select({ inputs: 1 })
    .lean();

  const files = await models.FileModel.find({
    _id: { $in: (link?.inputs ?? []).map((input) => input.fileId) },
  })
    .select({ tagIds: 1 })
    .lean();

  return [
    ...new Set([(await getInputTag()).id, ...files.flatMap((file) => file.tagIds.map(String))]),
  ];
};

/** Imports one of the job's input files with Diff: Input and the tags of the job's inputs already in Medior, then links it, which also deletes ComfyUI's identical copy. */
export const importComfyJobInput = async (job: MomoJob, media: MomoMediaReference) => {
  const tagIds = await getInputImportTagIds(job.id);

  await withResources(
    [IMPORT_RESOURCE],
    0,
    [serverShutdownSignal],
    async () => await importComfyFile(media, { tagIds }),
  );

  await matchComfyJobFiles(job);
};

/**
 * Imports the job's inputs and videos that no Medior file holds, then links them, which also deletes ComfyUI's identical copies. Returns how many files it imported and why each video that failed did.
 * Each input file is imported once, and videos take the tags their import gives. Stopping takes effect before the next file.
 */
const importExternalJobFiles = async (job: MomoJob, signal: AbortSignal) => {
  const { external } = await matchComfyJobFiles(job);
  if (!external.length) return { errors: [], importedCount: 0 };

  const inputs = external.filter((file) => "field_id" in file);
  const importedHashes = new Set<string>();
  let errors: string[] = [];
  let importedCount = 0;

  if (inputs.length) {
    const tagIds = await getInputImportTagIds(job.id);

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
            { tagIds },
          ),
      );

      importedHashes.add(input.md5);
      importedCount++;
    }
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

/** Imports every job's inputs and videos that no Medior file holds, one job at a time, as a server job; a job whose files fail is counted and the rest still import. */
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

/** The kind's jobs of up to 50 IDs, archived or not, leaving out those ComfyUI no longer lists. */
export const listSelectedMomoJobs = async (ids: string[], kind: MomoKindId) =>
  (
    await comfyRequest<MomoJobPage>("/h3-library/jobs/query", {
      body: { filter: "selected", ids, kind, limit: 50, tab: "all" },
    })
  ).jobs;

/** The jobs with the IDs that ComfyUI lists, of every kind, each listed apart; its listing leaves out jobs it can't read. */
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

/**
 * Archives a job whose archive was requested, once nothing of it is queued or running, while a video its current revision finalized is still archived in Medior or was deleted from it.
 * A request the job no longer fits, such as after it was archived, edited, or its video unarchived, is dropped.
 */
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

  // A file missing from the library was deleted before its output was marked.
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

/** Archives the jobs whose archive was requested, one at a time, logging a failure so the jobs after it are still archived. */
const archiveRequestedJobs = async (jobs: MomoJob[]) => {
  for (const job of jobs) {
    try {
      await archiveRequestedJob(job);
    } catch (error) {
      fileLog(`[ComfyUI] Archiving ${job.title} with its video failed: ${error.message}`, {
        type: "error",
      });
    }
  }
};

/**
 * Records that the jobs whose videos were imported as the Medior files archived by hand are to be archived too, which deletes their outputs in ComfyUI, and archives them now when ComfyUI is connected.
 * Otherwise they're archived once it connects, or once a job's queued or running phase ends; a failure is logged, since the files are archived either way.
 */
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
    fileLog(`[ComfyUI] Archiving the jobs of archived videos failed: ${error.message}`, {
      type: "error",
    });
  }
};

/**
 * Imports what linked jobs finalized while Medior wasn't connected, archives the files of those archived meanwhile, archives the jobs whose videos were archived by hand meanwhile, and marks the jobs deleted meanwhile.
 * Links that import their videos, links that already did, and links waiting for their job's archive are followed, each job apart, so one that fails leaves the rest to catch up.
 */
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

  // The listing leaves out jobs it can't read, so only a job ComfyUI can't find is taken as deleted.
  for (const id of ids.filter((jobId) => !listed.has(jobId))) {
    const res = await comfyFetch(`/h3-library/jobs/${id}/position`);
    if (res.status === 404) await markComfyJobDeleted(id);
  }
};

/**
 * Follows ComfyUI's job library for the server's life: imports linked jobs' videos as they finalize, archives their files as they're archived, and catches up whenever the connection opens.
 * Every job's files are matched with Medior's on each connection and as the job changes, and input files that links recorded before get the Diff: Input tag at start.
 */
export const startComfyJobImports = () => {
  tagComfyInputs();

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

            // A job busy when its video was archived by hand is archived once its phase ends.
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
