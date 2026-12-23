import fs from "fs/promises";
import path from "path";
import * as models from "medior/_generated/server/models";
import { deleteFiles, relinkFiles } from "medior/server/database/actions/files";
import {
  assertMediaPathIndexesReady,
  describeFileCleanupByStats,
  FileCleanup,
  FileOperationModel,
  finishFileOperation,
} from "medior/server/database/file-operations";
import { mediaPathKey } from "medior/server/database/media-paths";
import { withMetadataMutation } from "medior/server/database/metadata-mutations";
import { readMirrorStatus } from "medior/server/database/mirror-status";
import { getOwnedPaths } from "medior/server/database/owned-paths";
import { makeRepairReporter } from "medior/server/database/repair-progress";
import { measureFolder, queueStorageBackup } from "medior/server/database/storage-backup";
import {
  assertNoStorageBalance,
  queueStorageBalance,
} from "medior/server/database/storage-balance";
import {
  assertNoStorageMirror,
  clearMirrorWalk,
  queueStorageMirrorReconciliation,
  queueStorageMirrorSync,
} from "medior/server/database/storage-mirror";
import {
  assertNoStorageRelocation,
  queueStorageMove,
  queueStorageSwap,
} from "medior/server/database/storage-relocation";
import { chunkArray, CONSTANTS, Fmt, getCountLabel } from "medior/utils/common";
import {
  getConfig,
  getHasEvacuatingLocation,
  getIsActiveScratchPath,
  makeAction,
  NtfsFileIdentity,
  sortByStoredNtfsIdentity,
} from "medior/utils/server";
import { readFolderEntries, readFolderEntriesIfExists } from "medior/utils/server/folder-entries";
import { hashMediaFile } from "medior/utils/server/media-output";
import { runConcurrent } from "medior/utils/server/work-signal";

type StorageDirectory = Awaited<ReturnType<typeof readStorageDirectory>>;

type StorageRecord = Pick<models.FileSchema, "hash" | "path" | "thumb"> & { _id: unknown };

type StorageRecovery = {
  hash: string;
  id: string;
  missingFile: boolean;
  missingThumb: boolean;
  path: string;
  thumbPath: string;
};

let isScanningStorage = false;

const isStoredFile = async (filePath?: string) => {
  let exists = false;

  if (filePath) {
    try {
      exists = (await fs.stat(filePath)).isFile();
    } catch (error) {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
    }
  }

  return exists;
};

const readStorageDirectory = async (directory: string) => {
  const entries = await readFolderEntriesIfExists(directory);

  return entries
    ? new Set(entries.filter((entry) => !entry.isFolder).map((entry) => entry.name.toLowerCase()))
    : null;
};

export const backUpFolders = makeAction(async () => queueStorageBackup());

export const balanceFileStorage = makeAction(async () => {
  if (getConfig().db.fileStorage.placement === "ordered")
    throw new Error("Set Placement to Balanced or Fill Limit in Settings first.");

  await assertMediaPathIndexesReady();
  await assertNoStorageRelocation();
  await assertNoStorageMirror();
  await queueStorageBalance();
});

export const deleteUntrackedStorageFiles = makeAction(
  async ({ paths, repairId }: { paths: string[]; repairId: string }) => {
    const { checkCancelled, report, run, signal } = makeRepairReporter(
      repairId,
      "deleteUntrackedStorageFiles",
    );

    return run(async () => {
      const removedPaths: string[] = [];

      for (const batch of chunkArray(paths, 200)) {
        checkCancelled();

        await withMetadataMutation(async () => {
          const ownedPaths = await getOwnedPaths(batch);
          const untrackedPaths: string[] = [];

          await runConcurrent(
            batch,
            CONSTANTS.FILE.IO_CONCURRENCY,
            async (filePath) => {
              checkCancelled();

              if (!(await isStoredFile(filePath))) removedPaths.push(filePath);
              else if (!ownedPaths.has(mediaPathKey(filePath))) untrackedPaths.push(filePath);
            },
            signal,
          );

          if (untrackedPaths.length) {
            checkCancelled();

            const cleanup: FileCleanup[] = [];

            for (const filePath of untrackedPaths) {
              const entry = await describeFileCleanupByStats(filePath);

              if (entry) cleanup.push(entry);
            }

            if (cleanup.length) {
              checkCancelled();

              const operation = await FileOperationModel.create({ cleanup, state: "COMMITTED" });

              await finishFileOperation(operation._id);
            }

            checkCancelled();

            await runConcurrent(
              untrackedPaths,
              CONSTANTS.FILE.IO_CONCURRENCY,
              async (filePath) => {
                if (!(await isStoredFile(filePath))) removedPaths.push(filePath);
              },
              signal,
            );
          }
        });

        report(
          `Removed ${getCountLabel(removedPaths.length, "untracked file")} of ${Fmt.commas(paths.length)}.`,
          "progress",
        );
      }

      return { removedPaths, retainedCount: paths.length - removedPaths.length };
    });
  },
);

export const getFolderSize = makeAction(async ({ folderPath }: { folderPath: string }) =>
  measureFolder(folderPath),
);

export const getMirrorStatus = makeAction(async () => ({
  ...(await readMirrorStatus()),
  pendingCount: await models.FileModel.countDocuments({ mirrorPending: true }),
}));

export const moveStorageLocation = makeAction(
  async ({ fromLocation, toLocation }: { fromLocation: string; toLocation: string }) =>
    queueStorageMove(fromLocation, toLocation),
);

export const swapStorageLocations = makeAction(async () => queueStorageSwap());

export const removeMissingStorageRecords = makeAction(
  async ({ fileIds, repairId }: { fileIds: string[]; repairId: string }) => {
    const { checkCancelled, lock, report, run, signal, unlock } = makeRepairReporter(
      repairId,
      "removeMissingStorageRecords",
    );

    return run(async () => {
      let removedCount = 0;
      let retainedCount = 0;

      lock(fileIds);

      for (const batch of chunkArray(fileIds, 200)) {
        checkCancelled();

        await withMetadataMutation(async () => {
          const files = await models.FileModel.find({ _id: { $in: batch } })
            .select({ path: 1 })
            .lean();

          const missingIds: string[] = [];

          await runConcurrent(
            files,
            CONSTANTS.FILE.IO_CONCURRENCY,
            async (file) => {
              checkCancelled();

              if (!(await isStoredFile(file.path))) missingIds.push(String(file._id));
            },
            signal,
          );

          if (missingIds.length) {
            checkCancelled();

            const result = await deleteFiles({
              fileIds: missingIds,
              withComfyRestore: false,
              withDeletedHashes: false,
            });
            if (!result.success) throw new Error(result.error);
          }

          removedCount += missingIds.length;
          retainedCount += files.length - missingIds.length;
        });

        unlock(batch);
        report(
          `Removed ${getCountLabel(removedCount, "missing record")} and kept ${Fmt.commas(retainedCount)} whose files are now present.`,
          "progress",
        );
      }

      return { removedCount, retainedCount };
    });
  },
);

export const scanFileStorage = makeAction(async ({ repairId }: { repairId: string }) => {
  if (isScanningStorage) throw new Error("A file storage scan is already running.");

  const { checkCancelled, lock, progress, report, run, signal, unlock } = makeRepairReporter(
    repairId,
    "scanFileStorage",
  );

  isScanningStorage = true;

  try {
    return await run(async () => {
      await assertMediaPathIndexesReady();

      const locations: string[] = [];

      for (const location of getConfig().db.fileStorage.locations) {
        checkCancelled();

        const resolved = path.resolve(location);
        const stats = await fs.stat(resolved);

        if (!stats.isDirectory())
          throw new Error(`Storage location is not a directory: ${location}`);

        if (!locations.some((existing) => mediaPathKey(existing) === mediaPathKey(resolved)))
          locations.push(resolved);
      }

      if (!locations.length) throw new Error("No file storage locations are configured.");

      lock(
        (await models.FileModel.find().select({ _id: 1 }).lean()).map((file) => String(file._id)),
      );

      const candidates: StorageRecovery[] = [];
      const directories = new Map<string, StorageDirectory>();
      const matches = new Map<string, string | null>();
      const scanStartedAt = Date.now();
      let inspected = 0;

      const reportInspected = () => {
        const rate = Math.round((inspected * 1000) / Math.max(1, Date.now() - scanStartedAt));

        progress(
          `Storage scan: checked ${getCountLabel(inspected, "record")} at ${rate.toLocaleString()} records/s, ${candidates.length.toLocaleString()} need recovery.`,
        );
      };

      const inspectRecords = async (files: StorageRecord[]) => {
        const groupedPaths = new Map<string, { directory: string; paths: Set<string> }>();
        const lastFile = files[files.length - 1];
        const retainedKeys = new Set(
          [lastFile?.path, lastFile?.thumb?.path]
            .filter(Boolean)
            .map((filePath) => mediaPathKey(path.dirname(path.resolve(filePath)))),
        );
        const retainedDirectories = new Map<string, StorageDirectory>();
        const storedPaths = new Set<string>();

        for (const file of files) {
          checkCancelled();

          for (const filePath of [file.path, file.thumb?.path].filter(Boolean)) {
            const resolved = path.resolve(filePath);
            const directory = path.dirname(resolved);
            const key = mediaPathKey(directory);

            if (!groupedPaths.has(key)) groupedPaths.set(key, { directory, paths: new Set() });

            groupedPaths.get(key).paths.add(resolved);
          }
        }

        progress(
          `Storage scan: checking ${getCountLabel(files.length, "record")} across ${getCountLabel(groupedPaths.size, "folder")}, ${inspected.toLocaleString()} already checked.`,
        );

        await runConcurrent(
          [...groupedPaths],
          CONSTANTS.FILE.IO_CONCURRENCY,
          async ([key, { directory, paths }]) => {
            checkCancelled();

            const names = directories.has(key)
              ? directories.get(key)
              : await readStorageDirectory(directory);

            for (const filePath of paths) {
              checkCancelled();

              const name = path.basename(filePath).toLowerCase();

              if (names?.has(name) || (names && (await isStoredFile(filePath))))
                storedPaths.add(mediaPathKey(filePath));
            }

            if (retainedKeys.has(key)) retainedDirectories.set(key, names);
          },
          signal,
        );

        directories.clear();

        for (const [key, names] of retainedDirectories) directories.set(key, names);

        const foundIds: string[] = [];

        for (const file of files) {
          checkCancelled();

          const missingFile = !storedPaths.has(mediaPathKey(file.path));
          const missingThumb = !storedPaths.has(mediaPathKey(file.thumb?.path));

          if (!missingFile && !missingThumb) foundIds.push(String(file._id));
          else {
            candidates.push({
              hash: file.hash,
              id: String(file._id),
              missingFile,
              missingThumb,
              path: file.path,
              thumbPath: file.thumb?.path,
            });

            if (missingFile && file.path)
              matches.set(path.basename(file.path).toLowerCase(), undefined);

            if (missingThumb) {
              if (file.thumb?.path)
                matches.set(path.basename(file.thumb.path).toLowerCase(), undefined);

              if (file.hash) matches.set(`${file.hash}-thumb.jpg`.toLowerCase(), undefined);
            }
          }
        }

        unlock(foundIds);
        inspected += files.length;
        reportInspected();
      };

      report("Checking recorded paths against directory listings.");
      reportInspected();

      for (const hasPath of [true, false]) {
        const cursor = models.FileModel.find({
          pathKey: hasPath ? { $type: "string" } : { $not: { $type: "string" } },
        })
          .select({ hash: 1, path: 1, "thumb.path": 1 })
          .sort(hasPath ? { pathKey: 1 } : {})
          .lean()
          .cursor({ batchSize: 2000 });

        const records: StorageRecord[] = [];

        try {
          for await (const file of cursor) {
            checkCancelled();
            records.push(file);

            if (records.length >= 2000) {
              await inspectRecords(records);
              records.length = 0;
            }
          }

          if (records.length) await inspectRecords(records);
        } finally {
          await cursor.close();
        }
      }

      directories.clear();
      reportInspected();

      report(
        `Found ${getCountLabel(candidates.length, "record")} with missing media or thumbnails.`,
      );

      const filesLeftInStorageOnly = new Map<string, string>();
      const matchIdentities = new Map<string, NtfsFileIdentity>();
      const pendingDirectories: string[] = [];
      const pendingPaths: string[] = [];
      let ownershipCheck = Promise.resolve();
      let scanned = 0;
      let scanVolumeId: string;

      const findStorageOnly = async () => {
        if (pendingPaths.length) {
          const paths = pendingPaths.splice(0);

          ownershipCheck = ownershipCheck.then(async () => {
            checkCancelled();

            const ownedKeys = await getOwnedPaths(paths);

            for (const filePath of paths) {
              if (!ownedKeys.has(mediaPathKey(filePath)))
                filesLeftInStorageOnly.set(mediaPathKey(filePath), filePath);
            }
          });

          await ownershipCheck;
        }
      };

      const scanDirectory = async (directory: string) => {
        checkCancelled();

        for (const entry of await readFolderEntries(directory)) {
          checkCancelled();

          const filePath = path.join(directory, entry.name);

          if (entry.isFolder) {
            if (!getIsActiveScratchPath(filePath)) pendingDirectories.push(filePath);
          } else {
            const name = entry.name.toLowerCase();

            if (matches.has(name)) {
              const previous = matches.get(name);

              if (previous === undefined) {
                matches.set(name, filePath);
                matchIdentities.set(mediaPathKey(filePath), {
                  fileId: entry.fileId.toString(),
                  volumeId: scanVolumeId,
                });
              } else if (previous && mediaPathKey(previous) !== mediaPathKey(filePath))
                matches.set(name, null);
            }

            if (!/-thumb(-\d+)?\.\w+$/i.test(entry.name) && !getIsActiveScratchPath(filePath)) {
              pendingPaths.push(filePath);

              if (pendingPaths.length >= 1000) await findStorageOnly();
            }

            scanned++;

            if (scanned % 1000 === 0)
              progress(
                `Storage scan: searched ${getCountLabel(scanned, "file")} for recovery candidates.`,
              );
          }
        }
      };

      const roots = locations.filter(
        (location) =>
          !locations.some((other) => {
            const relative = path.relative(other, location);

            return (
              relative &&
              !path.isAbsolute(relative) &&
              relative !== ".." &&
              !relative.startsWith(`..${path.sep}`)
            );
          }),
      );

      for (const location of roots) {
        report(`Searching file storage: ${location}`);
        progress(`Storage scan: searching ${location}.`);
        scanVolumeId = (await fs.stat(location, { bigint: true })).dev.toString();
        pendingDirectories.push(location);

        while (pendingDirectories.length) {
          checkCancelled();

          await runConcurrent(
            pendingDirectories.splice(-CONSTANTS.FILE.IO_CONCURRENCY),
            CONSTANTS.FILE.IO_CONCURRENCY,
            scanDirectory,
            signal,
          );
        }
      }

      await findStorageOnly();

      const claimedPaths = new Set<string>();
      const fileIdsLeftInDbOnly: string[] = [];
      const matchPaths = [...matches.values()].filter(Boolean);
      const occupiedPaths = new Set<string>();
      const pendingRelinks: Parameters<typeof relinkFiles>[0]["filesToRelink"] = [];
      let recoveredFiles = 0;
      let recoveredThumbs = 0;
      let unresolvedThumbs = 0;

      for (const batch of chunkArray(matchPaths, 1000)) {
        checkCancelled();

        const ownedKeys = await getOwnedPaths(batch);

        for (const key of ownedKeys) occupiedPaths.add(key);
      }

      const matchHashes = new Map<string, string>();
      const hashedPaths = sortByStoredNtfsIdentity(
        [
          ...new Set(
            candidates
              .filter((candidate) => candidate.missingFile && candidate.path && candidate.hash)
              .map((candidate) => matches.get(path.basename(candidate.path).toLowerCase()))
              .filter((match) => match && !occupiedPaths.has(mediaPathKey(match))),
          ),
        ],
        (match) => matchIdentities.get(mediaPathKey(match)) ?? {},
      );

      for (const [index, match] of hashedPaths.entries()) {
        checkCancelled();

        try {
          matchHashes.set(mediaPathKey(match), (await hashMediaFile(match, signal)).toLowerCase());
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
        }

        if (index % 250 === 0)
          progress(
            `Storage scan: hashed ${(index + 1).toLocaleString()} / ${hashedPaths.length.toLocaleString()} files found for missing media.`,
          );
      }

      const flushRelinks = async () => {
        checkCancelled();

        if (pendingRelinks.length) {
          const res = await relinkFiles({ filesToRelink: pendingRelinks });
          if (!res.success) throw new Error(res.error);

          pendingRelinks.length = 0;
        }
      };

      for (const [index, candidate] of candidates.entries()) {
        checkCancelled();

        let recoveredPath: string;
        let recoveredThumbPath: string;

        if (candidate.missingFile && candidate.path && candidate.hash) {
          const match = matches.get(path.basename(candidate.path).toLowerCase());

          if (
            match &&
            !claimedPaths.has(mediaPathKey(match)) &&
            matchHashes.get(mediaPathKey(match)) === candidate.hash.toLowerCase()
          )
            recoveredPath = match;
        }

        if (candidate.missingThumb) {
          const match =
            (candidate.thumbPath &&
              matches.get(path.basename(candidate.thumbPath).toLowerCase())) ||
            matches.get(`${candidate.hash}-thumb.jpg`.toLowerCase());

          if (
            match &&
            !claimedPaths.has(mediaPathKey(match)) &&
            !occupiedPaths.has(mediaPathKey(match))
          )
            recoveredThumbPath = match;
        }

        if (recoveredPath || recoveredThumbPath) {
          const keys = [recoveredPath, recoveredThumbPath].filter(Boolean).map(mediaPathKey);

          pendingRelinks.push({
            expectedHash: candidate.hash,
            expectedPath: candidate.path,
            expectedThumbPath: candidate.thumbPath ?? null,
            id: candidate.id,
            path: recoveredPath ?? candidate.path,
            thumbPath: recoveredThumbPath ?? candidate.thumbPath ?? null,
          });

          for (const key of keys) {
            claimedPaths.add(key);
            filesLeftInStorageOnly.delete(key);
          }
        }

        if (candidate.missingFile) {
          if (recoveredPath) recoveredFiles++;
          else fileIdsLeftInDbOnly.push(candidate.id);
        }

        if (candidate.missingThumb) {
          if (recoveredThumbPath) recoveredThumbs++;
          else unresolvedThumbs++;
        }

        if (pendingRelinks.length >= 250) await flushRelinks();

        if (index % 250 === 0)
          progress(
            `Storage scan: resolved ${(index + 1).toLocaleString()} / ${candidates.length.toLocaleString()} candidates, recovered ${getCountLabel(recoveredFiles, "media path")} and ${getCountLabel(recoveredThumbs, "thumbnail path")}.`,
          );
      }

      await flushRelinks();

      report(
        `Recovered ${getCountLabel(recoveredFiles, "media path")} and ${getCountLabel(recoveredThumbs, "thumbnail path")}. ${getCountLabel(fileIdsLeftInDbOnly.length, "media file")} and ${getCountLabel(unresolvedThumbs, "thumbnail")} remain unresolved.`,
        "success",
      );

      if (fileIdsLeftInDbOnly.length || unresolvedThumbs)
        report(
          "Unresolved paths were kept. Review missing records and untracked files in the Storage Reconciliation results below, and use Regenerate Missing Thumbnails for missing thumbnails.",
        );

      return {
        fileIdsLeftInDbOnly,
        filesLeftInStorageOnly: [...filesLeftInStorageOnly.values()],
        recoveredFiles,
        recoveredThumbs,
        unresolvedThumbs,
      };
    });
  } finally {
    isScanningStorage = false;
  }
});

const assertCanQueueStoragePass = async () => {
  if (!getConfig().db.fileStorage.mirrorLocations.length && !getHasEvacuatingLocation())
    throw new Error("Add a mirror location or mark a location for evacuation in Settings first.");

  await assertMediaPathIndexesReady();
  await assertNoStorageRelocation();
  await assertNoStorageBalance();
};

export const reconcileStorageMirror = makeAction(async () => {
  await assertCanQueueStoragePass();
  await clearMirrorWalk({ isFinishedOnly: true });
  await queueStorageMirrorReconciliation();
});

export const syncStorageMirror = makeAction(async () => {
  await assertCanQueueStoragePass();
  await queueStorageMirrorSync();
});
