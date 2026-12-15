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

const fileDownloads = new Map<string, Promise<string>>();

const mediaDownloads = new Map<string, Promise<MomoMedia>>();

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

const getLinkFileIds = (links: models.ComfyJobSchema[]) => [
  ...new Set(
    links.flatMap((link) => [
      ...link.inputs.map((input) => String(input.fileId)),
      ...link.outputs.filter((output) => output.fileId).map((output) => String(output.fileId)),
    ]),
  ),
];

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

export const freeComfyMemory = makeAction(async ({ withCache }: { withCache: boolean }) => {
  await comfyRequest("/free", { body: { free_memory: withCache, unload_models: true } });
});

export const setMomoSamplePreviews = makeAction(
  async ({ isEnabled }: { isEnabled: boolean }) =>
    (
      await comfyRequest<{ dispatch: MomoDispatchStatus }>("/h3-library/previews", {
        body: { enabled: isEnabled },
      })
    ).dispatch,
);

export const setMomoSegmentSettings = makeAction(
  async (changes: Partial<MomoSegmentSettings>) =>
    (
      await comfyRequest<{ dispatch: MomoDispatchStatus }>("/h3-library/segment-settings", {
        body: changes,
      })
    ).dispatch,
);

export const listMomoKinds = makeAction(
  async () => (await comfyRequest<{ kinds: MomoKind[] }>("/h3-library/kinds")).kinds,
);

export const listMomoJobs = makeAction(queryMomoJobs);

export const listComfyJobLinks = makeAction(async ({ momoJobIds }: { momoJobIds: string[] }) => {
  const links = (await models.ComfyJobModel.find({ momoJobId: { $in: momoJobIds } }).lean()).map(
    (link) => leanModelToJson<models.ComfyJobSchema>(link),
  );

  return { files: await listLinkedFiles(getLinkFileIds(links)), links };
});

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

    for (const { fileId, index } of [...stitches.values()].sort((a, b) => b.index - a.index))
      fileIds.splice(index, 0, fileId);

    const orderedIds = [...new Set(fileIds)];
    const files = new Map((await listLinkedFiles(orderedIds)).map((file) => [file.id, file]));

    return orderedIds.map((id) => files.get(id)).filter((file) => file && !file.isArchived);
  },
);

export const listComfyFiles = makeAction(
  async ({ fileIds }: { fileIds: string[] }) => await listLinkedFiles(fileIds),
);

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

export const listFileComfyJobs = makeAction(async ({ fileId }: { fileId: string }) => {
  const links = (
    await models.ComfyJobModel.find({
      $or: [{ "inputs.fileId": fileId }, { "outputs.fileId": fileId }],
    }).lean()
  ).map((link) => leanModelToJson<models.ComfyJobSchema>(link));

  return { files: await listLinkedFiles(getLinkFileIds(links)), links };
});

export const getMomoJobPosition = makeAction(
  async ({ jobId }: { jobId: string }) =>
    await comfyRequest<{ archived: boolean; index: number; kind: MomoKindId }>(
      getJobRoute(jobId, "/position"),
    ),
);

export const getMomoMedia = makeAction(async ({ route }: { route: string }) => {
  if (!MEDIA_ROUTE.test(route)) throw new Error("Not a media route of a job.");

  return await shareDownload(
    mediaDownloads,
    route,
    async () => {
      const res = await comfyFetch(route);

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

export const getComfyFileCopy = makeAction(async ({ hash }: { hash: string }) => {
  const files = await models.FileModel.find({ hash }).select({ path: 1 }).lean();

  for (const file of files) if (await checkFileExists(file.path)) return { path: file.path };

  throw new Error("Medior has no file with this content.");
});

export const createMomoJob = makeAction(
  async ({ name, prompt, workflow }: { name?: string; prompt: object; workflow: object }) => {
    const { job, warnings } = await comfyRequest<{ job: MomoJob; warnings: string[] }>(
      "/h3-library/jobs",
      { body: { name, prompt, split: false, workflow } },
    );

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

export const deleteMomoJob = makeAction(async ({ jobId }: { jobId: string }) => {
  await comfyRequest(getJobRoute(jobId), { method: "DELETE" });
  await markComfyJobDeleted(jobId);
});

export const startComfyImport = makeAction(
  async () =>
    (await findJoinableJob("importComfyFiles")) ??
    startJob({ label: "ComfyUI Import", run: importExternalComfyFiles, type: "importComfyFiles" }),
);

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

export const exportMomoSanitizedWorkflow = makeAction(async ({ jobId }: { jobId: string }) => {
  const { workflow } = await comfyRequest<{ workflow: object }>(getJobRoute(jobId, "/workflow"));

  return (
    await comfyRequest<{ workflow: object }>("/h3-library/sanitized-workflow", {
      body: { workflow },
    })
  ).workflow;
});

export const getMomoJobEditor = makeAction(
  async ({ jobId }: { jobId: string }) =>
    await comfyRequest<MomoJobEditor>(getJobRoute(jobId, "/settings")),
);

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

export const cancelMomoJobDraftCount = makeAction(
  async ({ draftId }: { draftId: string }) =>
    await comfyRequest("/h3-library/counts/cancel", { body: { draft_id: draftId } }),
);

export const editMomoJobSettings = makeAction(
  async (args: {
    changes: Record<string, boolean | number | string>;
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

export const openComfyClipSource = makeAction(
  async ({ path: filePath }: { path: string }) => await openClipSource(filePath),
);

export const sendComfyInputs = makeAction(
  async ({ inputs, requestId }: { inputs: ComfyInputRequest[]; requestId: string }) =>
    await sendInputs(requestId, inputs),
);

export const stopComfyInputs = makeAction(
  async ({ requestId }: { requestId: string }) => await stopInputs(requestId),
);

type SyncedPreset = Pick<models.ComfyCharacterPresetSchema, "description" | "fileIds" | "id">;

type EarlierPreset = Pick<models.ComfyCharacterPresetSchema, "description" | "fileIds">;

interface PresetSlotDiff {
  enabled: MomoEditorField;
  field: MomoEditorField;
  fileId: string | null;
}

interface PresetJobPlan {
  diffs: PresetSlotDiff[];
  editor: MomoJobEditor;
  job: MomoJob;
  linkInputs: ComfyJobInput[];
  prompt: { id: string; value: string } | null;
}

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

const getIsSlotHeld = (editor: MomoJobEditor, field: MomoEditorField) =>
  getComfyEnabledField(editor.fields, field)?.value !== false && !!field.value;

const getSlotPictureId = (field: MomoEditorField, linkInputs: ComfyJobInput[]) =>
  String(
    linkInputs.find((input) => input.fieldId === field.id && input.value === field.value)?.fileId ??
      field.id,
  );

const getHeldPictureIds = (editor: MomoJobEditor, linkInputs: ComfyJobInput[]) =>
  getComfyReferenceFields(editor)
    .filter((field) => getIsSlotHeld(editor, field))
    .map((field) => getSlotPictureId(field, linkInputs));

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

const syncPresetJobs = async (
  preset: SyncedPreset,
  earlier: EarlierPreset,
  { jobs, links }: PresetLinkedJobs,
): Promise<ComfyPresetSkips> => {
  const busy = jobs.filter((job) => Object.keys(job.active).length > 0);
  const editable = jobs.filter((job) => !busy.includes(job));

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
      const offset = getComfyPictureOffset(editor.kind);
      const jobDescription = toComfyJobPictures(description, offset);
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

export const saveComfyCharacterPreset = makeAction(
  async ({
    description,
    fileIds,
    name,
    skipJobIds = [],
  }: {
    description: string;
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

export const getMomoPendingSummary = makeAction(
  async ({ kind }: { kind: MomoKindId }) =>
    await comfyRequest<MomoPendingSummary>("/h3-library/pending", { query: { kind } }),
);

export const listMomoUnfinishedJobIds = makeAction(
  async ({ kind }: { kind: MomoKindId }) =>
    (
      await comfyRequest<{ job_ids: string[] }>("/h3-library/selection/unfinished", {
        query: { kind },
      })
    ).job_ids,
);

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

export const queueMomoPhase = makeAction(
  async ({ jobIds, phase }: { jobIds: string[]; phase: MomoPhase }) =>
    await comfyRequest<{ dispatch: MomoDispatchStatus; jobs: MomoJob[]; jobs_truncated: boolean }>(
      `/h3-library/phase/${phase}`,
      { body: { client_id: getConfig().comfy.clientId, job_ids: jobIds } },
    ),
);

export const cancelMomoPhase = makeAction(
  async ({ jobId, phase }: { jobId: string; phase?: MomoPhase }) =>
    await comfyRequest<{ jobs: MomoJob[]; phase: MomoPhase; state: string }>(
      getJobRoute(jobId, "/cancel-phase"),
      { body: { phase } },
    ),
);
