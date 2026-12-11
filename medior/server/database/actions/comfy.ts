import path from "path";
import { createHash, randomUUID } from "crypto";
import { checkFileExists } from "trabecula/utils/server";
import * as models from "medior/_generated/server/models";
import * as actions from "medior/server/database/actions";
import {
  ComfyInputRequest,
  openComfyClipSource as openClipSource,
  sendComfyInputs as sendInputs,
  stopComfyInputs as stopInputs,
} from "medior/server/database/comfy-inputs";
import {
  getComfyClipIds,
  importComfyJobInput,
  importComfyJobOutputs,
  importExternalComfyFiles,
  linkComfyJob,
  listComfyJobsById,
  listSelectedMomoJobs,
  markComfyJobDeleted,
  setComfyJobLink,
  updateComfyJobLink,
} from "medior/server/database/comfy-jobs";
import { findJoinableJob, startJob } from "medior/server/database/jobs";
import type {
  ComfyJobInput,
  ComfyJobOutput,
  ComfyLinkedFile,
  ComfyPresetSkips,
  MomoDispatchStatus,
  MomoDraftCount,
  MomoEditorField,
  MomoJob,
  MomoJobEditor,
  MomoJobFilter,
  MomoJobPage,
  MomoJobSort,
  MomoKind,
  MomoKindId,
  MomoLibraryTab,
  MomoMediaReference,
  MomoPendingSummary,
  MomoPhase,
  MomoQueuePage,
  MomoRevisionChange,
  MomoSafetyStatus,
  MomoSeedMode,
  MomoSegmentSettings,
  MomoSoundtrack,
  MomoSplitPlan,
} from "medior/utils/common";
import {
  chunkArray,
  dayjs,
  fillComfyCharacter,
  Fmt,
  getComfyEnabledField,
  getComfyPictureOffset,
  getComfyReferenceFields,
  getCountLabel,
  isDeepEqual,
  namesRemovedComfyPicture,
  renumberComfyPictures,
  toComfyJobPictures,
} from "medior/utils/common";
import { getConfig, leanModelToJson, makeAction, objectIds } from "medior/utils/server";
import {
  COMFY_MEDIA_FOLDER,
  comfyFetch,
  comfyRequest,
  connectComfyNow,
  getComfyStatus,
  saveComfyResponse,
} from "medior/utils/server/comfy";

/** The media routes momo-minimax gives jobs: an input's thumbnail and the SAM mask preview. */
const MEDIA_ROUTE = /^\/h3-library\/jobs\/[0-9a-f]{32}\/(media\/\d+|mask-preview)(\?[\w=&.-]*)?$/;

const MEDIA_EXTS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/svg+xml": "svg",
  "video/mp4": "mp4",
};

interface MomoMedia {
  isPending: boolean;
  path: string;
  retryAfter: number;
}

/** The files downloaded or downloading this session, by job update and file. */
const fileDownloads = new Map<string, Promise<string>>();

/** The job media downloading now, by route. */
const mediaDownloads = new Map<string, Promise<MomoMedia>>();

/**
 * The download under the key, started when there is none, so requests made meanwhile share it.
 * A failed download is dropped, so the next request tries again, and a finished one stays only with `isKept`.
 */
const shareDownload = <T>(
  downloads: Map<string, Promise<T>>,
  key: string,
  download: () => Promise<T>,
  isKept: boolean,
) => {
  if (!downloads.has(key)) {
    const pending = download();

    downloads.set(key, pending);
    pending.then(
      () => {
        if (!isKept) downloads.delete(key);
      },
      () => downloads.delete(key),
    );
  }

  return downloads.get(key);
};

const getJobRoute = (jobId: string, route = "") =>
  `/h3-library/jobs/${encodeURIComponent(jobId)}${route}`;

/** A job link's character preset and Medior input files, which copies and segments of the job take too. */
interface LinkSource {
  characterPresetId: string;
  inputs: ComfyJobInput[];
}

const getLinkSource = async (jobId: string): Promise<LinkSource> => {
  const link = await models.ComfyJobModel.findOne({ momoJobId: jobId })
    .select({ characterPresetId: 1, inputs: 1 })
    .lean();

  return {
    characterPresetId: link?.characterPresetId ? String(link.characterPresetId) : null,
    inputs: link?.inputs ?? [],
  };
};

/**
 * Links the segments a split made, which take its character preset and Medior input files and import their outputs, stitched video included.
 * Each segment is linked even when another fails, and those that failed are named afterward.
 */
const linkMomoSegments = async (segments: MomoJob[], { characterPresetId, inputs }: LinkSource) => {
  const failed: string[] = [];

  for (const job of segments) {
    try {
      await linkComfyJob({
        autoImport: true,
        characterPresetId,
        inputs,
        momoJobId: job.id,
        name: job.title,
        segmentGroup: job.segment.group,
      });
    } catch (error) {
      failed.push(`${job.title} (${error.message})`);
    }
  }

  if (failed.length) throw new Error(`Medior couldn't link ${failed.join(", ")}.`);
};

/** The files, with only what the ComfyUI tab shows of them. */
const listLinkedFiles = async (fileIds: string[]): Promise<ComfyLinkedFile[]> => {
  const [files, clipIds] = await Promise.all([
    models.FileModel.find({ _id: { $in: objectIds(fileIds) } })
      .select({
        duration: 1,
        ext: 1,
        hash: 1,
        height: 1,
        isArchived: 1,
        originalName: 1,
        path: 1,
        "thumb.frameHeight": 1,
        "thumb.frameWidth": 1,
        "thumb.path": 1,
        width: 1,
      })
      .lean(),
    getComfyClipIds(fileIds),
  ]);

  return files.map((file) => ({
    duration: file.duration ?? null,
    ext: file.ext,
    hash: file.hash,
    height: file.height,
    id: String(file._id),
    isArchived: !!file.isArchived,
    isClip: clipIds.has(String(file._id)),
    originalName: file.originalName,
    path: file.path,
    thumb: file.thumb ?? null,
    width: file.width,
  }));
};

/** The links' input files and imported outputs, once each. */
const getLinkFileIds = (links: models.ComfyJobSchema[]) => [
  ...new Set(
    links.flatMap((link) => [
      ...link.inputs.map((input) => String(input.fileId)),
      ...link.outputs.filter((output) => output.fileId).map((output) => String(output.fileId)),
    ]),
  ),
];

/** A page of the kind's jobs in a library tab, matching the search and filter. */
const queryMomoJobs = async (args: {
  filter: MomoJobFilter;
  ids?: string[];
  kind: MomoKindId;
  limit: number;
  offset: number;
  search: string;
  sort: MomoJobSort;
  tab: MomoLibraryTab;
}) =>
  await comfyRequest<MomoJobPage>("/h3-library/jobs/query", {
    body: {
      filter: args.filter,
      ids: args.ids ?? [],
      kind: args.kind,
      limit: args.limit,
      offset: args.offset,
      q: args.search,
      sort: args.sort,
      tab: args.tab,
    },
  });

/** Runs the action on each of the kind's jobs one at a time, 50 IDs per listing, and returns why any failed or weren't listed. */
const runListedMomoJobs = async (
  jobIds: string[],
  kind: MomoKindId,
  run: (job: MomoJob) => Promise<void>,
) => {
  const errors: string[] = [];

  for (const ids of chunkArray(jobIds, 50)) {
    const jobs = await listSelectedMomoJobs(ids, kind);

    const listed = new Set(jobs.map(({ id }) => id));
    const missingCount = ids.filter((id) => !listed.has(id)).length;

    if (missingCount) errors.push(`${Fmt.commas(missingCount)} that ComfyUI no longer lists`);

    for (const job of jobs) {
      try {
        await run(job);
      } catch (error) {
        errors.push(`${job.title}: ${error.message}`);
      }
    }
  }

  return errors;
};

/* -------------------------------------------------------------------------- */
/*                                 CONNECTION                                 */
/* -------------------------------------------------------------------------- */
/** Connects to ComfyUI now when it isn't connected, rather than at the next try, and returns the connection's status, whose change follows as an event. */
export const connectComfy = makeAction(async () => {
  connectComfyNow();
  return getComfyStatus();
});

export const getMomoSafety = makeAction(
  async () => await comfyRequest<MomoSafetyStatus>("/h3-library/safety"),
);

export const stopMomoQueue = makeAction(
  async () => await comfyRequest<MomoSafetyStatus>("/h3-library/safety/stop", { method: "POST" }),
);

/** Unloads ComfyUI's models, and with its cache, also clears the node outputs it keeps; ComfyUI does it once its running prompt ends. */
export const freeComfyMemory = makeAction(async ({ withCache }: { withCache: boolean }) => {
  await comfyRequest("/free", { body: { free_memory: withCache, unload_models: true } });
});

/** Turns Sampling Previews on or off. */
export const setMomoSamplePreviews = makeAction(
  async ({ isEnabled }: { isEnabled: boolean }) =>
    (
      await comfyRequest<{ dispatch: MomoDispatchStatus }>("/h3-library/previews", {
        body: { enabled: isEnabled },
      })
    ).dispatch,
);

/** Sets the automatic split's settings that changed, which momo-minimax applies to jobs saved afterwards, leaving the others as they are. */
export const setMomoSegmentSettings = makeAction(
  async (changes: Partial<MomoSegmentSettings>) =>
    (
      await comfyRequest<{ dispatch: MomoDispatchStatus }>("/h3-library/segment-settings", {
        body: changes,
      })
    ).dispatch,
);

/* -------------------------------------------------------------------------- */
/*                                   LIBRARY                                  */
/* -------------------------------------------------------------------------- */
/** The workflows momo-minimax runs, in the order their tabs are shown. */
export const listMomoKinds = makeAction(
  async () => (await comfyRequest<{ kinds: MomoKind[] }>("/h3-library/kinds")).kinds,
);

/** A page of the kind's jobs. */
export const listMomoJobs = makeAction(queryMomoJobs);

/** The Medior links of jobs, with the input files and imported outputs they show. */
export const listComfyJobLinks = makeAction(async ({ momoJobIds }: { momoJobIds: string[] }) => {
  const links = (await models.ComfyJobModel.find({ momoJobId: { $in: momoJobIds } }).lean()).map(
    (link) => leanModelToJson<models.ComfyJobSchema>(link),
  );

  return { files: await listLinkedFiles(getLinkFileIds(links)), links };
});

/**
 * The Medior files of the jobs' shown outputs, across every page of the listing in its order: the video each card shows, and a split's stitch once, after the last of its segments listed.
 * Archived files are left out, so the gallery holds what's still to rate or archive.
 */
export const listMomoGalleryFiles = makeAction(
  async (args: {
    filter: MomoJobFilter;
    ids: string[];
    kind: MomoKindId;
    search: string;
    sort: MomoJobSort;
    tab: MomoLibraryTab;
  }) => {
    const jobs: MomoJob[] = [];
    let offset = 0;
    let total = 1;

    while (offset < total) {
      const page = await queryMomoJobs({ ...args, limit: 50, offset });

      jobs.push(...page.jobs);
      offset += page.jobs.length;
      total = page.jobs.length ? page.total : 0;
    }

    const links = new Map(
      (
        await models.ComfyJobModel.find({ momoJobId: { $in: jobs.map(({ id }) => id) } })
          .select({ momoJobId: 1, outputs: 1 })
          .lean()
      ).map((link) => [link.momoJobId, link]),
    );

    const getFileId = (
      jobId: string,
      reference: MomoMediaReference,
      kind: ComfyJobOutput["kind"],
    ) => {
      const output = links
        .get(jobId)
        ?.outputs.find(
          (current) =>
            current.kind === kind &&
            current.status === "IMPORTED" &&
            current.filename === reference.filename &&
            current.subfolder === reference.subfolder &&
            current.folder === reference.type,
        );

      return output?.fileId ? String(output.fileId) : null;
    };

    const fileIds: string[] = [];
    const stitches = new Map<string, { fileId: string; index: number }>();

    for (const job of jobs) {
      const shownId =
        job.finalized && job.final_media ? getFileId(job.id, job.final_media, "final") : null;
      if (shownId) fileIds.push(shownId);

      const stitchId = job.segment?.stitched
        ? getFileId(job.id, job.segment.stitched, "stitched")
        : null;
      if (stitchId) stitches.set(job.segment.group, { fileId: stitchId, index: fileIds.length });
    }

    // Stitches go in from the last place back, so each earlier place still points after its segment.
    for (const { fileId, index } of [...stitches.values()].sort((a, b) => b.index - a.index))
      fileIds.splice(index, 0, fileId);

    const orderedIds = [...new Set(fileIds)];
    const files = new Map((await listLinkedFiles(orderedIds)).map((file) => [file.id, file]));

    return orderedIds.map((id) => files.get(id)).filter((file) => file && !file.isArchived);
  },
);

/** Medior files as the ComfyUI tab shows them, such as the ones chosen as a job's inputs. */
export const listComfyFiles = makeAction(
  async ({ fileIds }: { fileIds: string[] }) => await listLinkedFiles(fileIds),
);

/** The Medior files that jobs still in ComfyUI's library take as inputs, once each, from the jobs whose links changed last. */
export const listComfyInputFileIds = makeAction(async () => {
  const links = await models.ComfyJobModel.find({
    dateDeleted: null,
    "inputs.0": { $exists: true },
  })
    .sort({ dateModified: -1, _id: -1 })
    .select({ inputs: 1 })
    .lean();

  return [...new Set(links.flatMap((link) => link.inputs.map(({ fileId }) => String(fileId))))];
});

/** The jobs a file was made by or used in, with the other files they link. */
export const listFileComfyJobs = makeAction(async ({ fileId }: { fileId: string }) => {
  const links = (
    await models.ComfyJobModel.find({
      $or: [{ "inputs.fileId": fileId }, { "outputs.fileId": fileId }],
    }).lean()
  ).map((link) => leanModelToJson<models.ComfyJobSchema>(link));

  return { files: await listLinkedFiles(getLinkFileIds(links)), links };
});

/** The job's kind, whether it's archived, and its index in that kind's All Jobs, or Archived for an archived job, newest first, which finds the page it's on. */
export const getMomoJobPosition = makeAction(
  async ({ jobId }: { jobId: string }) =>
    await comfyRequest<{ archived: boolean; index: number; kind: MomoKindId }>(
      getJobRoute(jobId, "/position"),
    ),
);

/**
 * Downloads a job's input thumbnail or SAM mask preview, or says it's pending while ComfyUI defers it.
 * Requests for the route while it downloads share that download.
 */
export const getMomoMedia = makeAction(async ({ route }: { route: string }) => {
  if (!MEDIA_ROUTE.test(route)) throw new Error("Not a media route of a job.");

  return await shareDownload(
    mediaDownloads,
    route,
    async () => {
      const res = await comfyFetch(route);

      // momo-minimax defers a thumbnail while ComfyUI is busy, answering with when to ask again; other failures answer without one.
      if (res.status === 503 && res.headers.has("Retry-After"))
        return { isPending: true, path: null, retryAfter: Number(res.headers.get("Retry-After")) };
      else if (!res.ok || !res.body)
        throw new Error(`ComfyUI answered ${route} with HTTP ${res.status}.`);

      const ext = MEDIA_EXTS[res.headers.get("Content-Type")?.split(";")[0]] ?? "bin";
      const mediaPath = path.join(
        COMFY_MEDIA_FOLDER,
        `${createHash("sha256").update(route).digest("hex")}.${ext}`,
      );

      await saveComfyResponse(res, mediaPath);

      return { isPending: false, path: mediaPath, retryAfter: null };
    },
    false,
  );
});

/**
 * A job's input or output file from ComfyUI's folders, to show or open without Medior having it, downloaded once for each version of the job, such as its last update or revision.
 * Requests for the same download share it, so the file is never replaced while a video plays it.
 */
export const getMomoFile = makeAction(
  async ({
    jobId,
    media,
    version,
  }: {
    jobId: string;
    media: MomoMediaReference;
    version: number;
  }) => {
    const key = createHash("sha256")
      .update(`${jobId}\n${version}\n${media.type}/${media.subfolder}/${media.filename}`)
      .digest("hex");

    const filePath = path.join(COMFY_MEDIA_FOLDER, `${key}${path.extname(media.filename)}`);

    return await shareDownload(
      fileDownloads,
      key,
      async () => {
        if (await checkFileExists(filePath)) return filePath;

        const res = await comfyFetch("/view", {
          query: { filename: media.filename, subfolder: media.subfolder, type: media.type },
        });
        if (!res.ok || !res.body)
          throw new Error(
            `ComfyUI answered the download of ${media.filename} with HTTP ${res.status}.`,
          );

        await saveComfyResponse(res, filePath);
        return filePath;
      },
      true,
    );
  },
);

/** The path of a Medior file whose content has the MD5, which momo-minimax copies back in place of a file it deleted because Medior held an identical copy. */
export const getComfyFileCopy = makeAction(async ({ hash }: { hash: string }) => {
  const files = await models.FileModel.find({ hash }).select({ path: 1 }).lean();

  for (const file of files) if (await checkFileExists(file.path)) return { path: file.path };

  throw new Error("Medior has no file with this content.");
});

/**
 * The job's prompt and workflow from a workflow file the ComfyUI frontend converted, stored as a new job that imports its outputs.
 * It's a draft to edit first, so momo-minimax doesn't split it until its edits are saved.
 */
export const createMomoJob = makeAction(
  async ({ name, prompt, workflow }: { name?: string; prompt: object; workflow: object }) => {
    const { job, warnings } = await comfyRequest<{ job: MomoJob; warnings: string[] }>(
      "/h3-library/jobs",
      { body: { name, prompt, split: false, workflow } },
    );

    // A draft Medior can't link would never be edited here or import its outputs, so it's deleted again and the creation fails.
    try {
      await linkComfyJob({ autoImport: true, momoJobId: job.id, name: job.title });
    } catch (error) {
      try {
        await comfyRequest(getJobRoute(job.id), { method: "DELETE" });
      } catch (deleteError) {
        throw new Error(
          `${error.message} The draft stays in ComfyUI as ${job.title}: ${deleteError.message}`,
        );
      }

      throw error;
    }

    return { job, warnings };
  },
);

/**
 * Copies of the job, with new seeds or the same one, which take its character preset and Medior input files and import their outputs.
 * Copies longer than the split threshold are archived and split into segments, which take them too.
 */
export const copyMomoJob = makeAction(
  async ({
    count,
    jobId,
    withNewSeeds,
  }: {
    count: number;
    jobId: string;
    withNewSeeds: boolean;
  }) => {
    const source = await getLinkSource(jobId);

    const { jobs, segments, warnings } = await comfyRequest<{
      jobs: MomoJob[];
      segments: MomoJob[];
      warnings: string[];
    }>(getJobRoute(jobId, "/clone"), { body: { count, reroll: withNewSeeds } });

    // The copies exist in ComfyUI by now, so each is linked even when another fails, and the failures are named with the copy's warnings.
    const linkWarnings: string[] = [];

    for (const job of jobs) {
      try {
        await linkComfyJob({ autoImport: true, ...source, momoJobId: job.id, name: job.title });
      } catch (error) {
        linkWarnings.push(`Medior couldn't link ${job.title} (${error.message}).`);
      }
    }

    try {
      await linkMomoSegments(segments, source);
    } catch (error) {
      linkWarnings.push(error.message);
    }

    return { jobs, segments, warnings: [...warnings, ...linkWarnings] };
  },
);

/** The segments splitting a job would create, without creating them. */
export const getMomoSplitPlan = makeAction(
  async ({
    contextFrames,
    frames,
    jobId,
  }: {
    contextFrames: number;
    frames: number;
    jobId: string;
  }) =>
    await comfyRequest<MomoSplitPlan>(getJobRoute(jobId, "/segments/plan"), {
      body: { context: contextFrames, frames },
    }),
);

/** Splits a Character Swap into segments by hand, which take its character preset and Medior input files and import their outputs, stitched video included. */
export const splitMomoJob = makeAction(
  async ({
    contextFrames,
    frames,
    jobId,
  }: {
    contextFrames: number;
    frames: number;
    jobId: string;
  }) => {
    const source = await getLinkSource(jobId);

    const { jobs } = await comfyRequest<{ jobs: MomoJob[] }>(getJobRoute(jobId, "/segments"), {
      body: { context: contextFrames, frames },
    });

    await linkMomoSegments(jobs, source);

    return jobs;
  },
);

export const listMomoSegmentJobIds = makeAction(
  async ({ group }: { group: string }) =>
    (await comfyRequest<{ job_ids: string[] }>(`/h3-library/segments/${encodeURIComponent(group)}`))
      .job_ids,
);

/** Stitches a split's finalized segments, or has momo-minimax finalize again those it can't cut yet and stitch them after, returning how many it finalizes again. */
export const stitchMomoSegments = makeAction(
  async ({ group }: { group: string }) =>
    (
      await comfyRequest<{ jobs: MomoJob[]; refinalizing: string[] }>(
        `/h3-library/segments/${encodeURIComponent(group)}/stitch`,
        { method: "POST" },
      )
    ).refinalizing.length,
);

export const renameMomoJob = makeAction(
  async ({
    expectedRevision,
    jobId,
    name,
  }: {
    expectedRevision: number;
    jobId: string;
    name: string;
  }) => {
    const { job } = await comfyRequest<{ job: MomoJob }>(getJobRoute(jobId), {
      body: { expected_revision: expectedRevision, name },
      method: "PATCH",
    });

    await updateComfyJobLink(jobId, { name: job.title });

    return job;
  },
);

/** Deletes the job and its revisions from ComfyUI, keeping its outputs and their links in Medior. */
export const deleteMomoJob = makeAction(async ({ jobId }: { jobId: string }) => {
  await comfyRequest(getJobRoute(jobId), { method: "DELETE" });
  await markComfyJobDeleted(jobId);
});

/** Imports every job's inputs and videos that no Medior file holds, on the server one job at a time, and links them; returns the job's ID, or the running import's. */
export const startComfyImport = makeAction(
  async () =>
    (await findJoinableJob("importComfyFiles")) ??
    startJob({ label: "ComfyUI Import", run: importExternalComfyFiles, type: "importComfyFiles" }),
);

/** Imports one of a job's input files into Medior and links it. */
export const importMomoJobInput = makeAction(
  async ({
    jobId,
    kind,
    media,
  }: {
    jobId: string;
    kind: MomoKindId;
    media: MomoMediaReference;
  }) => {
    const [job] = await listSelectedMomoJobs([jobId], kind);
    if (!job) throw new Error("The job is no longer in ComfyUI.");

    await importComfyJobInput(job, {
      filename: media.filename,
      subfolder: media.subfolder,
      type: media.type,
    });
  },
);

/** Imports a finalized job's outputs now, trying failed and deleted ones again, and links the job when it isn't. Returns how many it imported and the outputs it skipped because Medior holds them, or throws why any failed. */
export const importMomoJobOutputs = makeAction(
  async ({ jobId, kind }: { jobId: string; kind: MomoKindId }) => {
    const [job] = await listSelectedMomoJobs([jobId], kind);
    if (!job?.finalized) throw new Error("Finalize the job before importing its outputs.");

    const { errors, held, importedCount } = await importComfyJobOutputs(job, {
      isRequested: true,
    });
    if (errors.length) throw new Error(errors.join(" "));

    return { held, importedCount };
  },
);

/** The job's workflow with every LoRA and media filename cleared, to share as it is. */
export const exportMomoSanitizedWorkflow = makeAction(async ({ jobId }: { jobId: string }) => {
  const { workflow } = await comfyRequest<{ workflow: object }>(getJobRoute(jobId, "/workflow"));

  return (
    await comfyRequest<{ workflow: object }>("/h3-library/sanitized-workflow", {
      body: { workflow },
    })
  ).workflow;
});

/* -------------------------------------------------------------------------- */
/*                                   EDITOR                                   */
/* -------------------------------------------------------------------------- */
export const getMomoJobEditor = makeAction(
  async ({ jobId }: { jobId: string }) =>
    await comfyRequest<MomoJobEditor>(getJobRoute(jobId, "/settings")),
);

/**
 * Counts the editor's unsaved values as momo-minimax would encode them, answering with what's known at once; a count that has to run arrives later as an onMomoDraftCounted event with the same draft ID.
 * The draft it replaces is cancelled while it waits.
 */
export const countMomoJobDraft = makeAction(
  async (args: {
    changes: Record<string, boolean | number | string>;
    draftId: string;
    expectedRevision: number;
    jobId: string;
    replaces?: string;
  }) =>
    await comfyRequest<MomoDraftCount>(getJobRoute(args.jobId, "/count"), {
      body: {
        changes: args.changes,
        draft_id: args.draftId,
        expected_revision: args.expectedRevision,
        replaces: args.replaces,
      },
      method: "POST",
    }),
);

/** Cancels a draft count while it waits for ComfyUI to be idle, so a closed editor's count never runs; one already running finishes. */
export const cancelMomoJobDraftCount = makeAction(
  async ({ draftId }: { draftId: string }) =>
    await comfyRequest("/h3-library/counts/cancel", { body: { draft_id: draftId } }),
);

/**
 * Saves the job's edited inputs as a new revision, and replaces its character preset and Medior input files when given them.
 * Edits that would drop a finalized job's Finalize result are saved as a new job instead, which takes the given preset and files or the job's own and imports its outputs.
 * A save that leaves the job longer than the split threshold archives it and splits it into segments, which take them too.
 */
export const editMomoJobSettings = makeAction(
  async (args: {
    changes: Record<string, boolean | number | string>;
    /** The job's character preset, which null unlinks. */
    characterPresetId?: string;
    expectedRevision: number;
    inputs?: ComfyJobInput[];
    jobId: string;
    name?: string;
    seedMode?: MomoSeedMode;
  }) => {
    const result = await comfyRequest<{
      changed: boolean;
      copied: boolean;
      job: MomoJob;
      preserved_phases: MomoPhase[];
      segments: MomoJob[];
      warnings: string[];
    }>(getJobRoute(args.jobId, "/settings"), {
      body: {
        changes: args.changes,
        expected_revision: args.expectedRevision,
        name: args.name,
        seed_mode: args.seedMode,
      },
      method: "PATCH",
    });

    const saved = await getLinkSource(args.jobId);
    const source: LinkSource = {
      characterPresetId:
        args.characterPresetId === undefined ? saved.characterPresetId : args.characterPresetId,
      inputs: args.inputs ?? saved.inputs,
    };

    // The edit is saved in ComfyUI by now, so links Medior can't record are named with the save's warnings instead of failing it.
    const linkWarnings: string[] = [];

    try {
      if (result.copied)
        await linkComfyJob({
          autoImport: true,
          ...source,
          momoJobId: result.job.id,
          name: result.job.title,
        });
      else if (args.inputs || args.characterPresetId !== undefined)
        await setComfyJobLink(result.job, {
          characterPresetId: args.characterPresetId,
          inputs: args.inputs,
        });
    } catch (error) {
      linkWarnings.push(
        `Medior couldn't record ${result.job.title}'s inputs and preset (${error.message}).`,
      );
    }

    try {
      await linkMomoSegments(result.segments, source);
    } catch (error) {
      linkWarnings.push(error.message);
    }

    return {
      isChanged: result.changed,
      isCopied: result.copied,
      job: result.job,
      preservedPhases: result.preserved_phases,
      segments: result.segments,
      warnings: [...result.warnings, ...linkWarnings],
    };
  },
);

export const listMomoRevisionChanges = makeAction(
  async ({ jobId, revision }: { jobId: string; revision: number }) =>
    (
      await comfyRequest<{ changes: MomoRevisionChange[] }>(
        getJobRoute(jobId, `/revisions/${revision}/changes`),
      )
    ).changes,
);

/**
 * Restores a revision as a new one, with its Finalize result and outputs when it was finalized and its videos are still there.
 * A restore that leaves an unfinalized job longer than the split threshold archives it and splits it into segments, which take its Medior input files.
 * Returns the job, its segments, and the phases the revision had that came back without their results: an Encode or Sample whose file, or the file it was made from, is gone, and a Finalize whose videos are gone.
 */
export const restoreMomoRevision = makeAction(
  async ({
    expectedRevision,
    jobId,
    revision,
  }: {
    expectedRevision: number;
    jobId: string;
    revision: number;
  }) => {
    const { job, left_out, segments, warnings } = await comfyRequest<{
      job: MomoJob;
      left_out?: MomoPhase[];
      segments: MomoJob[];
      warnings: string[];
    }>(getJobRoute(jobId, "/restore"), { body: { expected_revision: expectedRevision, revision } });

    await linkMomoSegments(segments, await getLinkSource(jobId));

    return { job, leftOutPhases: left_out ?? [], segments, warnings };
  },
);

/** Saves a revision without the results from the phase on, which runs it again once queued. */
export const redoMomoPhase = makeAction(
  async ({
    expectedRevision,
    jobId,
    phase,
  }: {
    expectedRevision: number;
    jobId: string;
    phase: MomoPhase;
  }) =>
    (
      await comfyRequest<{ job: MomoJob }>(getJobRoute(jobId, "/redo"), {
        body: { expected_revision: expectedRevision, phase },
      })
    ).job,
);

/**
 * Archives the job, deleting its current revision's output videos and keeping its record, Encode, and Sample, so Finalize can make them again once it's unarchived, or unarchives it.
 * Medior archives the files it imported from those videos once ComfyUI reports the archive.
 * Unarchiving a job longer than the split threshold archives it again and splits it into segments, which take its Medior input files.
 */
export const archiveMomoJob = makeAction(
  async ({
    expectedRevision,
    isArchived,
    jobId,
  }: {
    expectedRevision: number;
    isArchived: boolean;
    jobId: string;
  }) => {
    const { job, segments, warnings } = await comfyRequest<{
      job: MomoJob;
      segments: MomoJob[];
      warnings: string[];
    }>(getJobRoute(jobId, "/archive"), {
      body: { archived: isArchived, expected_revision: expectedRevision },
    });

    await linkMomoSegments(segments, await getLinkSource(jobId));

    return { job, segments, warnings };
  },
);

/**
 * Archives or unarchives the kind's jobs one at a time, as Archive and Unarchive do, skipping those already in that state, and returns those changed and why any others weren't.
 * Unarchived jobs longer than the split threshold are archived again and split, and their segments are returned with why any couldn't be split.
 */
export const archiveMomoJobs = makeAction(
  async ({
    isArchived,
    jobIds,
    kind,
  }: {
    isArchived: boolean;
    jobIds: string[];
    kind: MomoKindId;
  }) => {
    const changedIds: string[] = [];
    const segments: MomoJob[] = [];
    const warnings: string[] = [];

    const errors = await runListedMomoJobs(jobIds, kind, async (job) => {
      if (job.archived !== isArchived) {
        const result = await comfyRequest<{ segments: MomoJob[]; warnings: string[] }>(
          getJobRoute(job.id, "/archive"),
          { body: { archived: isArchived, expected_revision: job.revision } },
        );

        await linkMomoSegments(result.segments, await getLinkSource(job.id));

        changedIds.push(job.id);
        segments.push(...result.segments);
        warnings.push(...result.warnings);
      }
    });

    return { changedIds, errors, segments, warnings };
  },
);

/** Deletes the kind's jobs and their revisions from ComfyUI one at a time, as Delete does, and returns those deleted and why any others weren't. */
export const deleteMomoJobs = makeAction(
  async ({ jobIds, kind }: { jobIds: string[]; kind: MomoKindId }) => {
    const deletedIds: string[] = [];

    const errors = await runListedMomoJobs(jobIds, kind, async (job) => {
      await comfyRequest(getJobRoute(job.id), { method: "DELETE" });
      await markComfyJobDeleted(job.id);

      deletedIds.push(job.id);
    });

    return { deletedIds, errors };
  },
);

/** Shows the finalized video with the generated or source soundtrack, copying the video the first time. */
export const swapMomoSoundtrack = makeAction(
  async ({
    expectedRevision,
    jobId,
    track,
  }: {
    expectedRevision: number;
    jobId: string;
    track: MomoSoundtrack;
  }) =>
    (
      await comfyRequest<{ job: MomoJob }>(getJobRoute(jobId, "/soundtrack"), {
        body: { expected_revision: expectedRevision, track },
      })
    ).job,
);

/** Opens a video on this machine for Clip From File, returning its length, size, frame rate, and whether it has audio. */
export const openComfyClipSource = makeAction(
  async ({ path: filePath }: { path: string }) => await openClipSource(filePath),
);

/** Sends Medior files and clips of videos to ComfyUI's input folder as the values of a job's inputs, importing each clip into Medior. */
export const sendComfyInputs = makeAction(
  async ({ inputs, requestId }: { inputs: ComfyInputRequest[]; requestId: string }) =>
    await sendInputs(requestId, inputs),
);

export const stopComfyInputs = makeAction(
  async ({ requestId }: { requestId: string }) => await stopInputs(requestId),
);

/* -------------------------------------------------------------------------- */
/*                              CHARACTER PRESETS                             */
/* -------------------------------------------------------------------------- */
type SyncedPreset = Pick<models.ComfyCharacterPresetSchema, "description" | "fileIds" | "id">;

/** A preset as it was before a save overwrote it, whose description and image order its linked jobs' prompts follow. */
type EarlierPreset = Pick<models.ComfyCharacterPresetSchema, "description" | "fileIds">;

/** A reference image slot whose input differs from the linked preset's image: its field, the field's Enabled toggle, and the preset's Medior image, null for an empty slot. */
interface PresetSlotDiff {
  enabled: MomoEditorField;
  field: MomoEditorField;
  fileId: string | null;
}

/** A linked job that differs from its preset, with the slots that differ and its prompt as the preset sets it, when it changes. */
interface PresetJobPlan {
  diffs: PresetSlotDiff[];
  editor: MomoJobEditor;
  job: MomoJob;
  linkInputs: ComfyJobInput[];
  prompt: { id: string; value: string } | null;
}

/**
 * Sends the Medior images to ComfyUI's input folder once each, returning each one's input value by file, or why the send failed.
 * Each upload gets a new value, so only the images a slot needs are sent; images no longer in Medior are left out.
 */
const sendPresetImages = async (fileIds: string[]) => {
  if (!fileIds.length) return { error: "", values: new Map<string, string>() };

  try {
    const files = await models.FileModel.find({ _id: { $in: objectIds(fileIds) } })
      .select({ _id: 1 })
      .lean();

    const sent = await sendInputs(
      randomUUID(),
      files.map((file): ComfyInputRequest => ({ fileId: String(file._id), kind: "image" })),
    );

    return { error: "", values: new Map(sent.map((input) => [input.fileId, input.value])) };
  } catch (error) {
    return { error: error.message, values: new Map<string, string>() };
  }
};

/** The job's reference image slots whose inputs differ from the preset's images, leaving out an empty preset slot whose input has no Enabled toggle to turn off. */
const getPresetSlotDiffs = (
  editor: MomoJobEditor,
  linkInputs: ComfyJobInput[],
  fileIds: string[],
) =>
  getComfyReferenceFields(editor).flatMap((field, index): PresetSlotDiff[] => {
    const fileId = fileIds[index] ? String(fileIds[index]) : null;
    const enabled = getComfyEnabledField(editor.fields, field);
    const isFilled = enabled?.value !== false && !!field.value;
    const linked = linkInputs.find(
      (input) => input.fieldId === field.id && input.value === field.value,
    );
    const isMatch = fileId ? isFilled && String(linked?.fileId) === fileId : !isFilled || !enabled;

    return isMatch ? [] : [{ enabled, field, fileId }];
  });

/** Whether a reference slot is enabled and filled, so its image is one of the prompt's <Picture N>. */
const getIsSlotHeld = (editor: MomoJobEditor, field: MomoEditorField) =>
  getComfyEnabledField(editor.fields, field)?.value !== false && !!field.value;

/** The Medior image a reference slot holds, or its field's id for a file Medior didn't link. */
const getSlotPictureId = (field: MomoEditorField, linkInputs: ComfyJobInput[]) =>
  String(
    linkInputs.find((input) => input.fieldId === field.id && input.value === field.value)?.fileId ??
      field.id,
  );

/** The images a linked job's enabled reference slots hold, in slot order, which its prompt's <Picture N> follow. */
const getHeldPictureIds = (editor: MomoJobEditor, linkInputs: ComfyJobInput[]) =>
  getComfyReferenceFields(editor)
    .filter((field) => getIsSlotHeld(editor, field))
    .map((field) => getSlotPictureId(field, linkInputs));

/** The images the job's enabled reference slots hold once the preset's slot changes apply: a changed slot takes its image or is turned off, and any other slot keeps what it holds. */
const getSyncedPictureIds = (
  editor: MomoJobEditor,
  linkInputs: ComfyJobInput[],
  diffs: PresetSlotDiff[],
) =>
  getComfyReferenceFields(editor).flatMap((field) => {
    const diff = diffs.find((item) => item.field.id === field.id);

    if (diff?.fileId) return [diff.fileId];
    else if (diff?.enabled) return [];
    else if (getIsSlotHeld(editor, field)) return [getSlotPictureId(field, linkInputs)];
    else return [];
  });

/** The changes that put the preset's images into the differing slots, turning off the empty ones, and the job's Medior input files after them; an image no longer in Medior leaves its slot empty. */
const getPresetEdits = (
  diffs: PresetSlotDiff[],
  linkInputs: ComfyJobInput[],
  values: Map<string, string>,
) => {
  const changes: Record<string, boolean | string> = {};
  const presetInputs: ComfyJobInput[] = [];
  const replacedIds = new Set<string>();

  for (const { enabled, field, fileId } of diffs) {
    const value = values.get(fileId);

    if (value) {
      changes[field.id] = value;
      if (enabled) changes[enabled.id] = true;

      presetInputs.push({
        fieldId: field.id,
        fileId,
        kind: "image",
        label: field.media_label ?? field.label,
        value,
      });
      replacedIds.add(field.id);
    } else if (enabled) {
      changes[enabled.id] = false;
      replacedIds.add(field.id);
    }
  }

  const inputs = [
    ...linkInputs.filter(({ fieldId }) => !replacedIds.has(fieldId)),
    ...presetInputs,
  ];

  return { changes, inputs };
};

/** The unfinalized, unarchived jobs linked to the preset but those given, listed from ComfyUI, which fails while it can't be reached, with their links. */
const getPresetLinkedJobs = async (presetId: string, skipJobIds: string[]) => {
  const links = await models.ComfyJobModel.find({
    characterPresetId: presetId,
    momoJobId: { $nin: skipJobIds },
  })
    .select({ inputs: 1, momoJobId: 1 })
    .lean();

  const jobs = links.length
    ? (await listComfyJobsById(links.map(({ momoJobId }) => momoJobId))).filter(
        (job) => !job.archived && !job.finalized,
      )
    : [];

  return { jobs, links };
};

type PresetLinkedJobs = Awaited<ReturnType<typeof getPresetLinkedJobs>>;

/**
 * Brings the unfinalized jobs linked to the preset in line with it, leaving out the jobs given, as a new revision of each job that differs.
 * Their reference image inputs take its images still in Medior from the first, in the slots that differ, and their prompts take its description in place of {character} or its earlier description, with the <Picture N> of its images renumbered to follow a new order or left-out images.
 * Finalized and archived jobs are left as they are; jobs with a queued or running phase, whose edits momo-minimax refuses, are skipped and named, as are those it refused, those whose images couldn't be sent, those whose prompts hold neither text, and those whose prompts still name an image it no longer has.
 */
const syncPresetJobs = async (
  preset: SyncedPreset,
  earlier: EarlierPreset,
  { jobs, links }: PresetLinkedJobs,
): Promise<ComfyPresetSkips> => {
  const busy = jobs.filter((job) => Object.keys(job.active).length > 0);
  const editable = jobs.filter((job) => !busy.includes(job));

  // Images no longer in Medior are left out, so the pictures after them are numbered one lower, in the description too.
  const presetIds = preset.fileIds.map(String);
  const present = await models.FileModel.find({ _id: { $in: objectIds(presetIds) } })
    .select({ _id: 1 })
    .lean();
  const presentIds = new Set(present.map(({ _id }) => String(_id)));
  const fileIds = presetIds.filter((fileId) => presentIds.has(fileId));
  const description =
    fileIds.length < presetIds.length
      ? renumberComfyPictures(preset.description, presetIds, fileIds)
      : preset.description;

  const earlierIds = earlier.fileIds.map(String);
  const isReordered = !isDeepEqual(earlierIds, fileIds);
  // The earlier description in a prompt is found as the renumbering leaves it.
  const earlierText = isReordered
    ? renumberComfyPictures(earlier.description, earlierIds, fileIds)
    : earlier.description;
  const isRedescribed = !!description && earlierText !== description;

  const failed: ComfyPresetSkips["failed"] = [];
  const plans: PresetJobPlan[] = [];
  const removed: string[] = [];
  const unmatched: string[] = [];

  for (const job of editable) {
    try {
      const editor = await comfyRequest<MomoJobEditor>(getJobRoute(job.id, "/settings"));
      const linkInputs = links.find(({ momoJobId }) => momoJobId === job.id).inputs;
      const diffs = getPresetSlotDiffs(editor, linkInputs, fileIds);
      const field = editor.fields.find(({ input }) => input === "prompt");
      const text = String(field?.value ?? "");
      // The descriptions name the preset's images <Picture 1> onward, so in the prompt they follow the pictures the job names first, such as an image job's source.
      const offset = getComfyPictureOffset(editor.kind);
      const jobDescription = toComfyJobPictures(description, offset);
      // The prompt is renumbered from the images the job holds, which leave out any image missing when it was linked, to those it holds once the preset's slot changes apply, so a slot the preset leaves alone keeps its picture.
      const heldIds = getHeldPictureIds(editor, linkInputs);
      const syncedIds = getSyncedPictureIds(editor, linkInputs, diffs);
      const renumbered = isDeepEqual(heldIds, syncedIds)
        ? text
        : renumberComfyPictures(text, heldIds, syncedIds, offset);
      const filled = description
        ? fillComfyCharacter(renumbered, jobDescription, [toComfyJobPictures(earlierText, offset)])
        : null;
      const value = filled ?? renumbered;

      if (field && isRedescribed && filled === null && !renumbered.includes(jobDescription))
        unmatched.push(job.title);

      if (namesRemovedComfyPicture(text, heldIds, syncedIds, offset)) removed.push(job.title);

      if (diffs.length || (field && value !== text))
        plans.push({
          diffs,
          editor,
          job,
          linkInputs,
          prompt: field && value !== text ? { id: field.id, value } : null,
        });
    } catch (error) {
      failed.push({ error: error.message, name: job.title });
    }
  }

  const imageIds = [...new Set(plans.flatMap(({ diffs }) => diffs.map(({ fileId }) => fileId)))];
  const sent = await sendPresetImages(imageIds.filter(Boolean));

  for (const { diffs, editor, job, linkInputs, prompt } of plans) {
    if (sent.error && diffs.some(({ fileId }) => fileId))
      failed.push({ error: sent.error, name: job.title });
    else {
      try {
        const { changes, inputs } = getPresetEdits(diffs, linkInputs, sent.values);
        if (prompt) changes[prompt.id] = prompt.value;

        const result = await comfyRequest<{ job: MomoJob; segments: MomoJob[] }>(
          getJobRoute(job.id, "/settings"),
          { body: { changes, expected_revision: editor.revision }, method: "PATCH" },
        );

        if (diffs.length) await setComfyJobLink(result.job, { inputs });
        await linkMomoSegments(result.segments, { characterPresetId: preset.id, inputs });
      } catch (error) {
        failed.push({ error: error.message, name: job.title });
      }
    }
  }

  return {
    busy: busy.map(({ title }) => title),
    failed,
    missingCount: presetIds.length - fileIds.length,
    removed,
    unmatched,
  };
};

/** Deletes the character presets unless an unfinalized job is linked to one, unlinking the finalized and archived jobs that are. */
export const deleteComfyCharacterPreset = makeAction(
  async ({ args }: { args: { ids: string[] } }) => {
    const filter = { characterPresetId: { $in: args.ids } };
    const links = await models.ComfyJobModel.find(filter).select({ momoJobId: 1 }).lean();

    const blocking = links.length
      ? (await listComfyJobsById(links.map(({ momoJobId }) => momoJobId))).filter(
          (job) => !job.archived && !job.finalized,
        )
      : [];
    if (blocking.length)
      throw new Error(
        `Linked to ${getCountLabel(blocking.length, "unfinalized job")}: ${blocking.map(({ title }) => title).join(", ")}.`,
      );

    await models.ComfyJobModel.updateMany(filter, { $unset: { characterPresetId: 1 } });

    const res = await actions._deleteComfyCharacterPreset({ args });
    if (!res.success) throw new Error(res.error);
  },
);

/**
 * Saves the images and description as the character preset with the name, overwriting the one that has it, or else as a new preset.
 * An overwritten preset's linked jobs but those given are brought in line with it. Returns the preset, whether it was overwritten, and the linked jobs it couldn't fully update.
 */
export const saveComfyCharacterPreset = makeAction(
  async ({
    description,
    fileIds,
    name,
    skipJobIds = [],
  }: {
    description: string;
    /** The images in order, which ref_image_1 onward take. */
    fileIds: string[];
    name: string;
    skipJobIds?: string[];
  }) => {
    const trimmedName = name.trim();
    if (!trimmedName) throw new Error("Enter a name.");
    if (!fileIds.length) throw new Error("Put Medior images in the reference image inputs first.");

    const existing = await models.ComfyCharacterPresetModel.findOne({ name: trimmedName })
      .select({ description: 1, fileIds: 1 })
      .lean();

    // The linked jobs are listed before anything is written, so a save ComfyUI can't list them for fails whole and can be tried again.
    const linked = existing ? await getPresetLinkedJobs(String(existing._id), skipJobIds) : null;

    const updates = { description: description.trim(), fileIds, name: trimmedName };
    const res = existing
      ? await actions.updateComfyCharacterPreset({ args: { id: String(existing._id), updates } })
      : await actions.createComfyCharacterPreset({
          args: { ...updates, dateCreated: dayjs().toISOString() },
        });
    if (!res.success) throw new Error(res.error);
    if (!res.data) throw new Error("The preset no longer exists.");

    const skips: ComfyPresetSkips = linked
      ? await syncPresetJobs(
          res.data,
          {
            description: existing.description,
            fileIds: existing.fileIds.filter(Boolean).map(String),
          },
          linked,
        )
      : { busy: [], failed: [], missingCount: 0, removed: [], unmatched: [] };

    return { isOverwritten: !!existing, preset: res.data, skips };
  },
);

/* -------------------------------------------------------------------------- */
/*                                    QUEUE                                   */
/* -------------------------------------------------------------------------- */
export const getMomoQueuePage = makeAction(
  async (args: {
    filter: "all" | "problems";
    limit: number;
    offset: number;
    scope: "current" | "history";
  }) =>
    await comfyRequest<MomoQueuePage>("/h3-library/queue", {
      query: { filter: args.filter, limit: args.limit, offset: args.offset, scope: args.scope },
    }),
);

/** What Run All Pending would queue of the kind's jobs. */
export const getMomoPendingSummary = makeAction(
  async ({ kind }: { kind: MomoKindId }) =>
    await comfyRequest<MomoPendingSummary>("/h3-library/pending", { query: { kind } }),
);

/** The latest batch's jobs of the kind that still have phases to run. */
export const listMomoUnfinishedJobIds = makeAction(
  async ({ kind }: { kind: MomoKindId }) =>
    (
      await comfyRequest<{ job_ids: string[] }>("/h3-library/selection/unfinished", {
        query: { kind },
      })
    ).job_ids,
);

/**
 * Runs the jobs to completion, or every unfinished job of the kind, as one batch: all Encodes, then all Samples, then all Finalizes.
 * Of the selected jobs, only those with phases left are sent, since a selection can hold finalized jobs and ComfyUI counts every sent job toward its batch limit.
 * They're queued with Medior's client ID, which ComfyUI sends their progress and previews to.
 */
export const runMomoJobs = makeAction(
  async ({
    isAllPending = false,
    jobIds,
    kind,
  }: {
    isAllPending?: boolean;
    jobIds?: string[];
    kind: MomoKindId;
  }) => {
    const runnableIds = new Set<string>();

    for (const ids of isAllPending ? [] : chunkArray(jobIds, 50)) {
      for (const job of await listSelectedMomoJobs(ids, kind))
        if (!job.archived && job.pending_phases.length) runnableIds.add(job.id);
    }

    // The jobs keep the order they were given in, which ComfyUI runs each phase's jobs in.
    const runIds = isAllPending ? [] : jobIds.filter((id) => runnableIds.has(id));

    if (!isAllPending && !runIds.length)
      throw new Error("None of these jobs have phases left to run.");

    return await comfyRequest<{
      counts: Record<MomoPhase, number>;
      dispatch: MomoDispatchStatus;
      job_count: number;
      job_ids: string[];
      jobs: MomoJob[];
    }>("/h3-library/pipeline", {
      body: {
        all_pending: isAllPending,
        client_id: getConfig().comfy.clientId,
        job_ids: isAllPending ? undefined : runIds,
        kind: isAllPending ? kind : undefined,
      },
    });
  },
);

/** Runs one phase of each job, with Medior's client ID, which ComfyUI sends their progress and previews to. */
export const queueMomoPhase = makeAction(
  async ({ jobIds, phase }: { jobIds: string[]; phase: MomoPhase }) =>
    await comfyRequest<{ dispatch: MomoDispatchStatus; jobs: MomoJob[]; jobs_truncated: boolean }>(
      `/h3-library/phase/${phase}`,
      { body: { client_id: getConfig().comfy.clientId, job_ids: jobIds } },
    ),
);

/** Removes the job's queued phase and the later ones that depend on it, returning their jobs, or stops its running phase along with the rest of the queue, whose job follows in the update sent once it stops. */
export const cancelMomoPhase = makeAction(
  async ({ jobId, phase }: { jobId: string; phase?: MomoPhase }) =>
    await comfyRequest<{ jobs: MomoJob[]; phase: MomoPhase; state: string }>(
      getJobRoute(jobId, "/cancel-phase"),
      { body: { phase } },
    ),
);
