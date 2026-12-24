import { randomUUID } from "crypto";
import { QueryFilter, Schema } from "mongoose";
import { serverShutdownSignal } from "trabecula/utils/process";
import { FileModel, FileSchema, TagSchema } from "medior/_generated/server/models";
import * as actions from "medior/server/database/actions";
import { findJob } from "medior/server/database/jobs";
import { registerPersistenceModel } from "medior/server/database/persistence";
import {
  findVariations,
  JpegCompression,
  rankDuplicateQuality,
} from "medior/server/duplicate-quality";
import { chunkArray, CONSTANTS, dayjs, Fmt, round } from "medior/utils/common";
import {
  DUPLICATE_PAGE_SIZE,
  DuplicateSearchOptions,
  getVariationSettings,
  MIN_DUPLICATE_SIMILARITY,
  validateDuplicateSearchOptions,
} from "medior/utils/common/duplicate-search";
import {
  getThumbNtfsIdentity,
  getVisualExts,
  leanModelToJson,
  sortByStoredNtfsIdentity,
} from "medior/utils/server";
import { vectorRpc } from "medior/utils/server/rpc";
import { queueByKey, runConcurrent } from "medior/utils/server/work-signal";

export interface DuplicateGroup {
  files: (FileSchema & {
    difference: number | null;
    isVariation: boolean;
    jpeg: JpegCompression;
    similarity: number;
    tags: TagSchema[];
  })[];
  id: string;
  nearby: (FileSchema & { tags: TagSchema[] })[];
  nearbyCount: number;
  score: number;
}

interface ScanGroup {
  _id: string;
  files: {
    difference?: number;
    hash: string;
    id: string;
    isVariation?: boolean;
    score?: number;
  }[];
  keeperId?: string;
  scanId: string;
  score: number;
}

interface DuplicateDismissal {
  _id: string;
  dismissedAt: Date;
}

interface ScanMatch {
  _id: string;
  fileId: string;
  hash: string;
  matches: { hash: string; id: string; visual: number }[];
  scanId: string;
}

interface DuplicateScan {
  _id: string;
  cursor: string;
  elapsedMs: number;
  error: string;
  found: number;
  groupCursor: string;
  groupError: string;
  grouped: number;
  groupPaused?: boolean;
  groupVersion: number;
  matched: number;
  options: DuplicateSearchOptions;
  processed: number;
  scope: string;
  skipped: number;
  status: "complete" | "error" | "paused" | "running";
  total: number;
}

type GroupState = Pick<DuplicateScan, "found" | "groupCursor" | "groupError" | "grouped">;

interface GroupTask extends GroupState {
  claimedIds: Set<string>;
  filter: QueryFilter<FileSchema>;
  options: DuplicateSearchOptions;
  paused: boolean;
  pending: boolean;
  restart: boolean;
  run: Promise<void>;
  step: Promise<unknown>;
  wake: () => void;
}

interface RunningQuery {
  isSettled: boolean;
  query: Promise<SearchedChunk>;
  settled: Promise<void>;
}

interface SearchedChunk {
  cursor: string;
  matches: ScanMatch[];
  processed: number;
  skipped: number;
}

interface ScanTask {
  controller: AbortController;
  promise: Promise<void>;
  scan: DuplicateScan;
  startedAt: number;
}

const scanSchema = new Schema<DuplicateScan>({
  _id: String,
  cursor: String,
  elapsedMs: Number,
  error: String,
  found: Number,
  groupCursor: String,
  groupError: String,
  grouped: Number,
  groupPaused: Boolean,
  groupVersion: Number,
  matched: Number,
  options: {
    filter: String,
    minSimilarity: Number,
    searchProps: String,
    timeWindow: Number,
    variationBlockSize: Number,
    variationThreshold: Number,
  },
  processed: Number,
  scope: String,
  skipped: Number,
  status: String,
  total: Number,
});

scanSchema.index({ scope: 1 }, { unique: true });

const groupSchema = new Schema<ScanGroup>({
  _id: String,
  files: [
    {
      _id: false,
      difference: Number,
      hash: String,
      id: String,
      isVariation: Boolean,
      score: Number,
    },
  ],
  keeperId: String,
  scanId: String,
  score: Number,
});

groupSchema.index({ scanId: 1, score: -1, _id: 1 });

const dismissalSchema = new Schema<DuplicateDismissal>({
  _id: String,
  dismissedAt: Date,
});

const matchSchema = new Schema<ScanMatch>({
  _id: String,
  fileId: String,
  hash: String,
  matches: [{ _id: false, hash: String, id: String, visual: Number }],
  scanId: String,
});

const ScanGroupModel = registerPersistenceModel<ScanGroup>("ImageCopyPair", groupSchema);
const ScanMatchModel = registerPersistenceModel<ScanMatch>("ImageCopyMatch", matchSchema);
const DuplicateScanModel = registerPersistenceModel<DuplicateScan>("ImageCopyScan", scanSchema);
const DuplicateDismissalModel = registerPersistenceModel<DuplicateDismissal>(
  "DuplicateDismissal",
  dismissalSchema,
);

const BATCH_SIZE = 512;
const GROUP_BATCH_SIZE = 512;
const GROUP_VERSION = 10;
const NEARBY_PAGE_SIZE = 50;
const QUERIES_AHEAD = 16;
const QUERIES_IN_FLIGHT = 4;
const QUERY_SIZE = 128;

const fileProjection = { hash: 1, isArchived: 1, isCorrupted: 1 };

let starting = false;
const groupTasks = new Map<string, GroupTask>();
const optionSaves = new Map<string, Promise<unknown>>();
const tasks = new Map<string, ScanTask>();

const isEligible = (file: { isArchived?: boolean; isCorrupted?: boolean }) =>
  !file.isArchived && !file.isCorrupted;

const getVisualFileFilter = () => ({
  ext: new RegExp(
    `^(?:${getVisualExts()
      .map((ext) => Fmt.regexEscape(ext))
      .join("|")})$`,
    "i",
  ),
});

const findDiffusionIds = async (fileIds: string[]) => {
  const files = await FileModel.find({
    $or: ["comfyPrompt", "comfyWorkflow", "diffusionParams"].map((field) => ({
      [field]: { $ne: "", $type: "string" },
    })),
    _id: { $in: fileIds },
  })
    .select({ _id: 1 })
    .lean();

  return new Set(files.map((file) => String(file._id)));
};

const getMatchId = (scanId: string, fileId: string) => `${scanId}:match:${fileId}`;

const getDismissalId = (hashA: string, hashB: string) => [hashA, hashB].sort().join(":");

const findDismissalIds = async (pairs: [string, string][]) => {
  const ids = [...new Set(pairs.map(([hashA, hashB]) => getDismissalId(hashA, hashB)))];
  if (!ids.length) return new Set<string>();

  const dismissals = await DuplicateDismissalModel.find({ _id: { $in: ids } })
    .select({ _id: 1 })
    .lean();

  return new Set(dismissals.map((dismissal) => dismissal._id));
};

const getGroupScore = (files: ScanGroup["files"], keeperId: string) =>
  Math.max(0, ...files.filter((file) => file.id !== keeperId).map((file) => file.score));

const getGroupState = ({ found, groupCursor, groupError, grouped }: GroupState): GroupState => ({
  found,
  groupCursor,
  groupError,
  grouped,
});

const getScanState = (scan: DuplicateScan) => ({
  cursor: scan.cursor,
  elapsedMs: scan.elapsedMs,
  error: scan.error,
  matched: scan.matched,
  processed: scan.processed,
  skipped: scan.skipped,
  status: scan.status,
  total: scan.total,
});

const deleteScanRecords = async (scanId: string) => {
  await ScanMatchModel.deleteMany({
    _id: { $gt: getMatchId(scanId, ""), $lt: `${scanId}:match;` },
  });
  await ScanGroupModel.deleteMany({ scanId });
};

const scoreGroups = async (scanId: string, groups: Pick<ScanGroup, "_id" | "files">[]) => {
  const [files, scan] = await Promise.all([
    FileModel.find({
      _id: { $in: groups.flatMap((group) => group.files.map((file) => file.id)) },
      isArchived: { $ne: true },
    })
      .select({
        bitrate: 1,
        duration: 1,
        ext: 1,
        height: 1,
        path: 1,
        size: 1,
        thumb: 1,
        videoCodec: 1,
        width: 1,
      })
      .lean(),
    DuplicateScanModel.findById(scanId).select({ options: 1 }).lean(),
  ]);
  const byId = new Map(files.map((file) => [String(file._id), leanModelToJson<FileSchema>(file)]));
  const keeperIds: string[] = [];
  const variations: Awaited<ReturnType<typeof findVariations>>[] = [];
  const variationSettings = getVariationSettings(scan?.options ?? {});

  const orderedGroups = sortByStoredNtfsIdentity(
    groups.map((group, index) => ({ group, index })),
    ({ group }) => getThumbNtfsIdentity(byId.get(group.files[0].id)),
  );

  await runConcurrent(orderedGroups, CONSTANTS.FILE.IO_CONCURRENCY, async ({ group, index }) => {
    const available = group.files
      .filter((file) => byId.has(file.id))
      .map((file) => byId.get(file.id));

    keeperIds[index] = available.length
      ? (await rankDuplicateQuality(available))[0].id
      : group.files[0].id;
    variations[index] = byId.has(keeperIds[index])
      ? await findVariations(byId.get(keeperIds[index]), available, variationSettings)
      : new Map();
  });

  const storedIds = [...new Set([...keeperIds, ...groups.map((group) => group.files[0].id)])];
  const storedMatches = await ScanMatchModel.find({
    _id: { $in: storedIds.map((fileId) => getMatchId(scanId, fileId)) },
  })
    .select({ fileId: 1, matches: 1 })
    .lean();
  const storedScores = new Map(
    storedMatches.map((doc) => [
      doc.fileId,
      new Map(doc.matches.map((match) => [match.id, match.visual])),
    ]),
  );

  const getStoredScore = (referenceId: string, fileId: string) =>
    referenceId === fileId
      ? 100
      : (storedScores.get(referenceId)?.get(fileId) ?? storedScores.get(fileId)?.get(referenceId));

  const scores = groups.map((group, index) =>
    Object.fromEntries(
      group.files.map((file) => [file.id, getStoredScore(keeperIds[index], file.id)]),
    ),
  );
  const unscored = groups
    .map((group, index) => ({
      fileIds: group.files.map((file) => file.id).filter((id) => scores[index][id] === undefined),
      index,
      referenceId: keeperIds[index],
    }))
    .filter((group) => group.fileIds.length);

  if (unscored.length) {
    const vectorScores = await vectorRpc.scoreFileSimilarities({
      groups: unscored.map(({ fileIds, referenceId }) => ({ fileIds, referenceId })),
    });

    for (const [position, { index }] of unscored.entries())
      Object.assign(scores[index], vectorScores[position]);
  }

  return groups.map((group, index) => {
    const scoredFiles = group.files.map((file) => ({
      hash: file.hash,
      id: file.id,
      ...(typeof variations[index].get(file.id)?.difference === "number"
        ? { difference: variations[index].get(file.id).difference }
        : {}),
      ...(variations[index].get(file.id)?.isVariation ? { isVariation: true } : {}),
      score: round(scores[index][file.id] ?? 0, 1),
    }));

    return {
      files: scoredFiles,
      keeperId: keeperIds[index],
      score: getGroupScore(scoredFiles, keeperIds[index]),
    };
  });
};

export const getFileFilterMatch = async (filter: string | null) => {
  const match: QueryFilter<FileSchema> = filter
    ? (
        await actions.createFileFilterPipeline({
          ...JSON.parse(filter),
          isArchived: false,
          isCorrupted: null,
        })
      ).$match
    : {};

  delete match.isArchived;

  return Object.keys(match).length ? match : null;
};

const getGroupFilterKey = async (filter: string | null) =>
  JSON.stringify(await getFileFilterMatch(filter), (_, value) =>
    value instanceof RegExp ? String(value) : value,
  );

const prepareGrouping = async (scanId: string, task: GroupTask) => {
  const isRestart = task.restart;
  task.restart = false;

  if (isRestart) {
    task.claimedIds = new Set();
    task.found = 0;
    task.groupCursor = "";
    task.grouped = 0;
  }

  const scan = await DuplicateScanModel.findById(scanId)
    .select({ groupCursor: 1, grouped: 1, options: 1 })
    .lean();
  if (!scan) throw new Error("Duplicate search not found.");

  if (isRestart) await ScanGroupModel.deleteMany({ scanId });
  else {
    const groups = await ScanGroupModel.find({ scanId }).select({ files: 1 }).lean();

    task.claimedIds = new Set(groups.flatMap((group) => group.files.map((file) => file.id)));
    task.found = groups.length;
    task.groupCursor = scan.groupCursor;
    task.grouped = scan.grouped;
  }

  task.filter = await getFileFilterMatch(scan.options.filter);
  task.groupError = "";
  task.options = scan.options;

  await DuplicateScanModel.updateOne({ _id: scanId }, { $set: getGroupState(task) });
};

const formGroups = async (scanId: string, task: GroupTask, docs: ScanMatch[]) => {
  const fileIds = [
    ...new Set(docs.flatMap((doc) => [doc.fileId, ...doc.matches.map((match) => match.id)])),
  ];
  const [files, filteredFiles, diffusionIds] = await Promise.all([
    FileModel.find({ _id: { $in: fileIds } })
      .select(fileProjection)
      .lean(),
    task.filter
      ? FileModel.find({ $and: [task.filter, { _id: { $in: fileIds } }] })
          .select({ _id: 1 })
          .lean()
      : null,
    findDiffusionIds(fileIds),
  ]);
  const byId = new Map(
    files
      .filter((file) => isEligible(file) && !diffusionIds.has(String(file._id)))
      .map((file) => [String(file._id), file]),
  );
  const filteredIds = filteredFiles && new Set(filteredFiles.map((file) => String(file._id)));
  const groups: Pick<ScanGroup, "_id" | "files" | "scanId">[] = [];

  const isFiltered = (fileId: string) => !filteredIds || filteredIds.has(fileId);

  for (const doc of docs) {
    const source = byId.get(doc.fileId);

    if (source?.hash === doc.hash && isFiltered(doc.fileId) && !task.claimedIds.has(doc.fileId)) {
      const matches = doc.matches.filter(
        (match) =>
          byId.get(match.id)?.hash === match.hash &&
          match.visual >= task.options.minSimilarity &&
          !task.claimedIds.has(match.id) &&
          isFiltered(match.id),
      );

      if (matches.length) {
        const groupFiles = [
          { hash: doc.hash, id: doc.fileId },
          ...matches.map(({ hash, id }) => ({ hash, id })),
        ];

        groups.push({ _id: `${scanId}:${doc.fileId}`, files: groupFiles, scanId });

        for (const file of groupFiles) task.claimedIds.add(file.id);
      }
    }
  }

  return groups;
};

const keepGroups = async (
  scanId: string,
  task: GroupTask,
  groups: Pick<ScanGroup, "_id" | "files" | "scanId">[],
) => {
  const releasedIds: string[] = [];
  const scored = groups.length ? await scoreGroups(scanId, groups) : [];

  const keeperHashes = scored.map(
    ({ files, keeperId }) => files.find((file) => file.id === keeperId)?.hash,
  );
  const dismissalIds = await findDismissalIds(
    scored.flatMap(({ files }, index): [string, string][] =>
      keeperHashes[index] ? files.map((file) => [keeperHashes[index], file.hash]) : [],
    ),
  );

  const keptGroups = groups.flatMap((group, index) => {
    const { files, keeperId } = scored[index];
    const kept = files.filter(
      (file) =>
        file.id === keeperId ||
        (file.score >= task.options.minSimilarity &&
          !dismissalIds.has(getDismissalId(keeperHashes[index], file.hash))),
    );
    const released = kept.length > 1 ? files.filter((file) => !kept.includes(file)) : files;

    for (const file of released) {
      task.claimedIds.delete(file.id);
      releasedIds.push(file.id);
    }

    return kept.length > 1
      ? [{ ...group, files: kept, keeperId, score: getGroupScore(kept, keeperId) }]
      : [];
  });

  return { keptGroups, releasedIds };
};

const groupBatch = async (scanId: string, task: GroupTask, through: string) => {
  const docs = await ScanMatchModel.find({
    _id: { $gt: getMatchId(scanId, task.groupCursor), $lte: getMatchId(scanId, through) },
  })
    .sort({ _id: 1 })
    .limit(GROUP_BATCH_SIZE)
    .lean();
  if (!docs.length) return false;

  const lastMatchId = getMatchId(scanId, docs[docs.length - 1].fileId);
  const groups = await formGroups(scanId, task, docs);

  if (task.restart) return true;

  const { keptGroups, releasedIds } = await keepGroups(scanId, task, groups);

  if (task.restart) return true;

  const passedIds = releasedIds.filter((fileId) => getMatchId(scanId, fileId) <= lastMatchId);

  if (passedIds.length) {
    const retryDocs = await ScanMatchModel.find({
      _id: { $in: passedIds.map((fileId) => getMatchId(scanId, fileId)) },
    })
      .sort({ _id: 1 })
      .lean();
    const retried = await keepGroups(scanId, task, await formGroups(scanId, task, retryDocs));

    if (task.restart) return true;

    keptGroups.push(...retried.keptGroups);
  }

  if (keptGroups.length) {
    const result = await ScanGroupModel.bulkWrite(
      keptGroups.map(({ _id, ...group }) => ({
        updateOne: { filter: { _id }, update: { $set: group }, upsert: true },
      })),
      { ordered: false },
    );

    task.found += result.upsertedCount;
  }

  task.groupCursor = docs[docs.length - 1].fileId;
  task.grouped += docs.length;

  await DuplicateScanModel.updateOne({ _id: scanId }, { $set: getGroupState(task) });

  return true;
};

const isSearching = () => starting || tasks.size > 0;

const groupNextBatch = async (scanId: string, task: GroupTask) => {
  const through = (await DuplicateScanModel.findById(scanId).select({ cursor: 1 }).lean())?.cursor;

  return !!through && !isSearching() && (await groupBatch(scanId, task, through));
};

const wakeGrouping = () => {
  for (const task of groupTasks.values()) task.wake?.();
};

const runGrouping = async (scanId: string, task: GroupTask) => {
  let isPrepared = false;

  try {
    task.paused ||= !!(await DuplicateScanModel.findById(scanId).select({ groupPaused: 1 }).lean())
      ?.groupPaused;

    while (!serverShutdownSignal.aborted && !task.paused) {
      if (task.restart) {
        task.step = prepareGrouping(scanId, task);
        await task.step;
        isPrepared = true;
      } else if (isSearching()) {
        await new Promise<void>((resolve) => {
          task.wake = resolve;
        });
      } else if (!isPrepared) {
        task.step = prepareGrouping(scanId, task);
        await task.step;
        isPrepared = true;
      } else {
        task.pending = false;
        task.step = groupNextBatch(scanId, task);

        const hasGrouped = await task.step;

        if (!hasGrouped && !task.pending && !task.restart && !isSearching()) break;
      }
    }
  } catch (error) {
    task.groupError = error.message;

    await DuplicateScanModel.updateOne({ _id: scanId }, { $set: { groupError: error.message } });
  } finally {
    groupTasks.delete(scanId);

    if (task.restart && !task.paused && !serverShutdownSignal.aborted) startGrouping(scanId, true);
  }
};

const startGrouping = (scanId: string, restart = false) => {
  const running = groupTasks.get(scanId);

  if (running) {
    running.pending = true;
    running.restart ||= restart;
    running.wake?.();
  } else {
    const task: GroupTask = {
      claimedIds: new Set(),
      filter: null,
      found: 0,
      groupCursor: "",
      groupError: "",
      grouped: 0,
      options: null,
      paused: false,
      pending: false,
      restart,
      run: null,
      step: null,
      wake: null,
    };

    groupTasks.set(scanId, task);
    task.run = runGrouping(scanId, task).catch(console.error);
  }
};

const readFiles = (cursor: string) =>
  FileModel.find({ ...(cursor ? { _id: { $gt: cursor } } : {}), ...getVisualFileFilter() })
    .select(fileProjection)
    .sort({ _id: 1 })
    .limit(BATCH_SIZE)
    .lean()
    .exec();

type SearchFile = Awaited<ReturnType<typeof readFiles>>[number];

const makeChunkReader = (task: ScanTask) => {
  let chunks: SearchFile[][] = [];
  let isReadToEnd = false;
  let nextRead = readFiles(task.scan.cursor);

  nextRead.catch(() => null);

  return async () => {
    if (!chunks.length && !isReadToEnd) {
      const files = await nextRead;

      chunks = chunkArray(files, QUERY_SIZE);
      isReadToEnd = files.length < BATCH_SIZE;

      if (!isReadToEnd) {
        nextRead = readFiles(String(files[files.length - 1]._id));
        nextRead.catch(() => null);
      }
    }

    return chunks.shift() ?? null;
  };
};

const searchChunk = async (task: ScanTask, files: SearchFile[]): Promise<SearchedChunk> => {
  const { scan } = task;
  const diffusionIds = await findDiffusionIds(files.map((file) => String(file._id)));
  const sources = files
    .filter((file) => isEligible(file) && !diffusionIds.has(String(file._id)))
    .map((file) => ({ fileId: String(file._id), hash: file.hash }));
  const hashes = new Map(sources.map((file) => [file.fileId, file.hash]));
  const results = sources.length
    ? await vectorRpc.findDuplicateCandidates(
        { files: sources, minSimilarity: MIN_DUPLICATE_SIMILARITY },
        { signal: task.controller.signal },
      )
    : [];
  const matches: ScanMatch[] = [];
  let skipped = 0;

  for (const result of results) {
    if (!result.indexed) skipped++;
    else if (result.candidates.length) {
      matches.push({
        _id: getMatchId(scan._id, result.fileId),
        fileId: result.fileId,
        hash: hashes.get(result.fileId),
        matches: result.candidates.map((match) => ({
          hash: match.hash,
          id: match.fileId,
          visual: match.score,
        })),
        scanId: scan._id,
      });
    }
  }

  return {
    cursor: String(files[files.length - 1]._id),
    matches,
    processed: files.length,
    skipped,
  };
};

const storeChunks = async (task: ScanTask, chunks: SearchedChunk[], isLast: boolean) => {
  const { scan } = task;
  const matches = chunks.flatMap((chunk) => chunk.matches);

  if (matches.length) {
    const result = await ScanMatchModel.bulkWrite(
      matches.map(({ _id, ...match }) => ({
        updateOne: { filter: { _id }, update: { $set: match }, upsert: true },
      })),
      { ordered: false },
    );

    scan.matched += result.upsertedCount;
  }

  for (const chunk of chunks) {
    scan.cursor = chunk.cursor;
    scan.processed += chunk.processed;
    scan.skipped += chunk.skipped;
  }

  if (isLast) scan.status = "complete";

  await DuplicateScanModel.updateOne(
    { _id: scan._id },
    { $set: { ...getScanState(scan), elapsedMs: scan.elapsedMs + Date.now() - task.startedAt } },
  );
};

const searchAndStore = async (task: ScanTask) => {
  const { signal } = task.controller;
  const readChunk = makeChunkReader(task);
  const queries: RunningQuery[] = [];
  let hasWriteFailed = false;
  let isRead = false;
  let queuedWrites = 0;
  let searched: SearchedChunk[] = [];
  let storing: Promise<void> = null;

  const startQuery = (files: SearchFile[]) => {
    const query = searchChunk(task, files);
    const running: RunningQuery = { isSettled: false, query, settled: null };

    running.settled = (async () => {
      await Promise.allSettled([query]);
      running.isSettled = true;
    })();

    return running;
  };

  const startQueries = async () => {
    while (
      !isRead &&
      !signal.aborted &&
      queries.length < QUERIES_AHEAD &&
      queries.filter((query) => !query.isSettled).length < QUERIES_IN_FLIGHT
    ) {
      const files = await readChunk();

      if (!files) isRead = true;
      else if (!signal.aborted) queries.push(startQuery(files));
    }
  };

  try {
    await startQueries();

    while (queries.length) {
      signal.throwIfAborted();

      if (!queries[0].isSettled)
        await Promise.race(
          queries.filter((query) => !query.isSettled).map((query) => query.settled),
        );

      while (queries[0]?.isSettled) searched.push(await queries.shift().query);

      await startQueries();

      if (searched.reduce((count, chunk) => count + chunk.processed, 0) >= BATCH_SIZE) {
        if (queuedWrites >= 2 || hasWriteFailed) await storing;

        const chunks = searched;
        const previous = storing;

        searched = [];
        queuedWrites++;

        storing = (async () => {
          try {
            await previous;
            await storeChunks(task, chunks, false);
          } finally {
            queuedWrites--;
          }
        })();

        storing.catch(() => {
          hasWriteFailed = true;
        });
      }
    }

    signal.throwIfAborted();

    await storing;
    await storeChunks(task, searched, true);
  } finally {
    await Promise.allSettled([storing, ...queries.map((query) => query.query)]);
  }
};

const runScan = async (task: ScanTask) => {
  const { scan } = task;
  const signal = task.controller.signal;

  const abort = () => task.controller.abort(serverShutdownSignal.reason);

  serverShutdownSignal.addEventListener("abort", abort, { once: true });

  try {
    if (serverShutdownSignal.aborted) abort();

    signal.throwIfAborted();

    if (!(await vectorRpc.getSearchIndexStatus()).hasIndex)
      throw new Error(
        "Searching the whole library requires the similarity search index. Build it in Settings → Repair, then search again.",
      );

    scan.total = await FileModel.countDocuments(getVisualFileFilter());

    await searchAndStore(task);
  } catch (error) {
    scan.status = signal.aborted ? "paused" : "error";
    scan.error = signal.aborted ? "" : error.message;
  } finally {
    serverShutdownSignal.removeEventListener("abort", abort);
    scan.elapsedMs += Date.now() - task.startedAt;

    try {
      await DuplicateScanModel.updateOne({ _id: scan._id }, { $set: getScanState(scan) });
    } finally {
      tasks.delete(scan._id);
      startGrouping(scan._id);
      wakeGrouping();
    }
  }
};

export const getDuplicateScanProgress = async (args: { scanId?: string }) => {
  const saved = await DuplicateScanModel.findOne(
    args.scanId ? { _id: args.scanId } : { scope: "library" },
  ).lean();

  if (!saved) return null;

  if (saved.groupVersion !== GROUP_VERSION && !findJob("mergeDuplicates", saved._id)) {
    await DuplicateScanModel.updateOne(
      { _id: saved._id },
      {
        $set: {
          found: 0,
          groupCursor: "",
          groupError: "",
          grouped: 0,
          groupVersion: GROUP_VERSION,
        },
      },
    );
    await ScanGroupModel.deleteMany({ scanId: saved._id });
    startGrouping(saved._id, true);
  }

  const task = tasks.get(saved._id);
  const scan = task?.scan ?? saved;

  if (!task && !starting && scan.status === "running") {
    scan.status = "paused";

    await DuplicateScanModel.updateOne({ _id: scan._id }, { $set: { status: "paused" } });
  }

  if (
    !isSearching() &&
    !groupTasks.has(saved._id) &&
    !findJob("mergeDuplicates", saved._id) &&
    !saved.groupError &&
    !saved.groupPaused &&
    scan.cursor &&
    (await ScanMatchModel.exists({
      _id: {
        $gt: getMatchId(saved._id, saved.groupCursor),
        $lte: getMatchId(saved._id, scan.cursor),
      },
    })) &&
    !isSearching()
  )
    startGrouping(saved._id);

  const groupTask = groupTasks.get(saved._id);
  const groupState = groupTask?.restart
    ? { found: 0, groupCursor: "", groupError: "", grouped: 0 }
    : groupTask?.options
      ? getGroupState(groupTask)
      : getGroupState(saved);

  return {
    ...scan,
    ...groupState,
    elapsedMs: scan.elapsedMs + (task ? Date.now() - task.startedAt : 0),
    error: scan.error || groupState.groupError,
    isGrouping: !!groupTask && !groupTask.paused && !isSearching(),
    isGroupingPaused: !!saved.groupPaused,
    options: saved.options,
    status: task ? ("running" as const) : scan.status,
  };
};

export const isDuplicateScanGrouping = (scanId: string) => groupTasks.has(scanId);

export const waitForDuplicateGroupingSteps = () =>
  Promise.allSettled([...groupTasks.values()].map((groupTask) => groupTask.step));

export const pauseDuplicateScan = async (scanId: string) => {
  const task = tasks.get(scanId);

  task?.controller.abort();
  await task?.promise;
};

export const pauseDuplicateGrouping = async (scanId: string) => {
  await DuplicateScanModel.updateOne({ _id: scanId }, { $set: { groupPaused: true } });

  const task = groupTasks.get(scanId);
  if (!task) return;

  task.paused = true;
  task.wake?.();

  await task.run;
};

export const resumeDuplicateGrouping = async (scanId: string) => {
  await DuplicateScanModel.updateOne({ _id: scanId }, { $set: { groupPaused: false } });

  await groupTasks.get(scanId)?.run;

  startGrouping(scanId);
};

const saveDuplicateReviewOptions = async (scanId: string, options: DuplicateSearchOptions) => {
  validateDuplicateSearchOptions(options);

  const scan = await DuplicateScanModel.findById(scanId)
    .select({ groupError: 1, options: 1 })
    .lean();
  if (!scan) throw new Error("Duplicate search not found.");

  const savedVariations = getVariationSettings(scan.options);
  const variations = getVariationSettings(options);
  const isRegrouping =
    scan.options.minSimilarity !== options.minSimilarity ||
    savedVariations.blockSize !== variations.blockSize ||
    savedVariations.threshold !== variations.threshold ||
    (await getGroupFilterKey(scan.options.filter)) !== (await getGroupFilterKey(options.filter));

  if (isRegrouping && findJob("mergeDuplicates", scanId))
    throw new Error(
      "Wait for the selected duplicates to be archived before changing these settings.",
    );

  await DuplicateScanModel.updateOne(
    { _id: scanId },
    {
      $set: {
        options: { ...options },
        ...(isRegrouping ? { found: 0, groupCursor: "", groupError: "", grouped: 0 } : {}),
      },
    },
  );

  const isRetrying = !isRegrouping && !!scan.groupError;

  if (isRegrouping) {
    await ScanGroupModel.deleteMany({ scanId });
    startGrouping(scanId, true);
  } else if (isRetrying) startGrouping(scanId);

  return { isGrouping: isRegrouping || isRetrying, isRegrouping };
};

export const setDuplicateReviewOptions = (scanId: string, options: DuplicateSearchOptions) =>
  queueByKey(optionSaves, scanId, () => saveDuplicateReviewOptions(scanId, options));

export const startDuplicateScan = async (options: DuplicateSearchOptions) => {
  validateDuplicateSearchOptions(options);

  if (starting || tasks.size)
    throw new Error("Pause the current duplicate search before starting another.");

  starting = true;

  try {
    await waitForDuplicateGroupingSteps();

    let scan = await DuplicateScanModel.findOne({ scope: "library" }).lean<DuplicateScan>();

    if (!scan || scan.status === "complete") {
      if (scan && findJob("mergeDuplicates", scan._id))
        throw new Error("Wait for the selected duplicates to be archived before searching again.");

      if (scan) await deleteScanRecords(scan._id);

      scan = {
        _id: scan?._id ?? randomUUID(),
        cursor: "",
        elapsedMs: 0,
        error: "",
        found: 0,
        groupCursor: "",
        groupError: "",
        grouped: 0,
        groupVersion: GROUP_VERSION,
        matched: 0,
        options: { ...options },
        processed: 0,
        scope: "library",
        skipped: 0,
        status: "running",
        total: 0,
      };

      await DuplicateScanModel.replaceOne({ _id: scan._id }, scan, { upsert: true });
      startGrouping(scan._id, true);
    } else {
      if (findJob("mergeDuplicates", scan._id))
        throw new Error("Wait for the selected duplicates to be archived before resuming.");

      scan.error = "";
      scan.status = "running";

      await DuplicateScanModel.updateOne(
        { _id: scan._id },
        { $set: { error: "", status: "running" } },
      );
      await setDuplicateReviewOptions(scan._id, options);
    }

    const task: ScanTask = {
      controller: new AbortController(),
      promise: null,
      scan,
      startedAt: Date.now(),
    };

    tasks.set(scan._id, task);
    task.promise = runScan(task);
    task.promise.catch(console.error);

    return scan._id;
  } finally {
    starting = false;

    wakeGrouping();
  }
};

export const getDuplicateScanGroupsById = (scanId: string, groupIds: string[]) =>
  ScanGroupModel.find({ _id: { $in: groupIds }, scanId }).lean();

export const listDuplicateScanGroups = (scanId: string, minSimilarity: number) =>
  ScanGroupModel.find({ scanId, score: { $gte: minSimilarity } })
    .select({ files: 1, keeperId: 1 })
    .lean();

export const getDuplicateScanGroups = async (
  scanId: string,
  page: number,
  minSimilarity: number,
) => {
  const filter = { scanId, score: { $gte: minSimilarity } };
  const total = await ScanGroupModel.countDocuments(filter);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(total / DUPLICATE_PAGE_SIZE)));
  const groups = await ScanGroupModel.find(filter)
    .sort({ score: -1, _id: 1 })
    .skip((currentPage - 1) * DUPLICATE_PAGE_SIZE)
    .limit(DUPLICATE_PAGE_SIZE)
    .lean();

  return { groups, page: currentPage, total };
};

export const listNearbyFiles = async (
  scanId: string,
  groups: Pick<FileSchema, "dateCreated" | "id">[][],
  timeWindow: number,
) => {
  const scan = await DuplicateScanModel.findById(scanId).select({ options: 1 }).lean();
  const filter = await getFileFilterMatch(scan?.options.filter ?? null);

  return Promise.all(
    groups.map(async (files) => {
      const ranges: { end: number; start: number }[] = [];
      const times = files
        .filter((file) => file.dateCreated)
        .map((file) => dayjs(file.dateCreated).valueOf())
        .sort((a, b) => a - b);

      for (const time of times) {
        const end = time + timeWindow * 60_000;
        const last = ranges.at(-1);

        if (last && time - timeWindow * 60_000 <= last.end) last.end = end;
        else ranges.push({ end, start: time - timeWindow * 60_000 });
      }

      if (!ranges.length) return { count: 0, files: [] as FileSchema[] };

      const windows = ranges.map(({ end, start }) => ({
        dateCreated: { $gte: dayjs(start).toISOString(), $lte: dayjs(end).toISOString() },
      }));

      const query: QueryFilter<FileSchema> = {
        $and: [
          ...(filter ? [filter] : []),
          { $or: windows },
          {
            _id: { $nin: files.map((file) => file.id) },
            isArchived: { $ne: true },
            isCorrupted: { $ne: true },
          },
        ],
      };
      const [count, nearby] = await Promise.all([
        FileModel.countDocuments(query),
        FileModel.find(query).sort({ dateCreated: 1, _id: 1 }).limit(NEARBY_PAGE_SIZE).lean(),
      ]);

      return { count, files: nearby.map((file) => leanModelToJson<FileSchema>(file)) };
    }),
  );
};

export const updateDuplicateScanGroups = async (
  scanId: string,
  updates: { files: ScanGroup["files"]; group: Pick<ScanGroup, "_id" | "keeperId"> }[],
) => {
  const emptied = updates.filter((update) => update.files.length < 2);
  const kept = updates.filter(
    (update) =>
      update.files.length > 1 && update.files.some((file) => file.id === update.group.keeperId),
  );
  const rescored = updates.filter(
    (update) =>
      update.files.length > 1 && !update.files.some((file) => file.id === update.group.keeperId),
  );
  const scores = rescored.length
    ? await scoreGroups(
        scanId,
        rescored.map((update) => ({ _id: update.group._id, files: update.files })),
      )
    : [];
  const updated = new Map<string, Pick<ScanGroup, "files" | "keeperId" | "score">>([
    ...kept.map((update): [string, Pick<ScanGroup, "files" | "keeperId" | "score">] => [
      update.group._id,
      {
        files: update.files,
        keeperId: update.group.keeperId,
        score: getGroupScore(update.files, update.group.keeperId),
      },
    ]),
    ...rescored.map((update, index): [string, Pick<ScanGroup, "files" | "keeperId" | "score">] => [
      update.group._id,
      scores[index],
    ]),
  ]);

  if (updated.size)
    await ScanGroupModel.bulkWrite(
      [...updated].map(([_id, update]) => ({
        updateOne: { filter: { _id, scanId }, update: { $set: update } },
      })),
      { ordered: false },
    );

  if (emptied.length) {
    const result = await ScanGroupModel.deleteMany({
      _id: { $in: emptied.map((update) => update.group._id) },
      scanId,
    });
    const groupTask = groupTasks.get(scanId);

    if (result.deletedCount) {
      if (groupTask) groupTask.found = Math.max(0, groupTask.found - result.deletedCount);

      await DuplicateScanModel.updateOne(
        { _id: scanId },
        { $inc: { found: -result.deletedCount } },
      );
    }
  }

  return updated;
};

const saveDismissals = async (ids: string[]) => {
  if (ids.length)
    await DuplicateDismissalModel.bulkWrite(
      ids.map((_id) => ({
        updateOne: { filter: { _id }, update: { $set: { dismissedAt: new Date() } }, upsert: true },
      })),
      { ordered: false },
    );
};

export const dismissDuplicatePair = async (hashA: string, hashB: string) =>
  await saveDismissals([getDismissalId(hashA, hashB)]);

export const dismissDuplicateFiles = async (
  scanId: string,
  selected: { fileIds: string[]; groupId: string }[],
) => {
  const groups = await getDuplicateScanGroupsById(
    scanId,
    selected.map((group) => group.groupId),
  );
  const selectedIds = new Map(selected.map(({ fileIds, groupId }) => [groupId, new Set(fileIds)]));
  const dismissalIds: string[] = [];
  const updates: Parameters<typeof updateDuplicateScanGroups>[1] = [];

  for (const group of groups) {
    const keeper = group.files.find((file) => file.id === group.keeperId);
    const dismissed = group.files.filter(
      (file) => file.id !== group.keeperId && selectedIds.get(group._id).has(file.id),
    );

    if (keeper && dismissed.length) {
      dismissalIds.push(...dismissed.map((file) => getDismissalId(keeper.hash, file.hash)));
      updates.push({ files: group.files.filter((file) => !dismissed.includes(file)), group });
    }
  }

  await saveDismissals(dismissalIds);
  await updateDuplicateScanGroups(scanId, updates);
};
