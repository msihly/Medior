import fs from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import {
  checkFileExists,
  fileLog,
  INSTANCE_TEMP_FOLDER,
  isWithinFolder,
} from "trabecula/utils/server";
import type { BackgroundOperationSchema } from "medior/_generated/server/models";
import {
  addBackgroundOperationFailures,
  canRunBackgroundQueues,
  findQueuedBackgroundOperation,
  makeBackgroundOperationRunner,
  markInterruptedBackgroundOperations,
  queueBackgroundOperation,
  setBackgroundOperationStatus,
} from "medior/server/database/actions/background-operations";
import {
  backgroundExecution,
  checkBackgroundExecution,
} from "medior/server/database/background-execution";
import { getIsDatabaseLocked, withDatabaseLock } from "medior/server/database/database-lock";
import { runDetached } from "medior/server/database/metadata-mutations";
import {
  getDiskIds,
  getIsFolder,
  getIsSameFile,
  listFolder,
  MIRROR_CHECKERS,
  MirrorEntry,
  removeEmptiedFolders,
  removeFolderIfEmpty,
} from "medior/server/database/storage-mirror";
import {
  getCopyFailureReason,
  getEtaMs,
  getRunRate,
  STORAGE_TRANSFERS,
  trackStorageProgress,
} from "medior/server/database/storage-progress";
import { Fmt, getCountLabel, StorageBackupProgress } from "medior/utils/common";
import {
  getBackupDestinations,
  getBackupFolders,
  getConfig,
  getHasLinkedFolder,
  getMirrorRoots,
  getStorageRoots,
  getStorageSpace,
  writeJsonFile,
} from "medior/utils/server";
import { getDriveIdentity, syncMediaFile } from "medior/utils/server/media-output";
import { copyFileReadAhead } from "medior/utils/server/read-ahead-copy";
import { runConcurrent, workSignal } from "medior/utils/server/work-signal";

interface BackupFile {
  mtimeNs: bigint;
  relativePath: string;
  size: number;
}

interface BackupPlacement {
  changed: BackupFile[];
  copyBytes: number;
  destination: string;
  hasCopy: boolean;
  target: FolderTree;
  targetFolder: string;
  volumeKey: string;
}

interface BackupPlan extends BackupPlacement, BackupSource {
  isMove: boolean;
}

interface BackupSource extends FolderTree {
  databaseCopies: string[];
  databaseFolder: string | null;
  folder: string;
  realFolder: string;
  tables: string[];
}

interface FolderTree {
  files: Map<string, BackupFile>;
  folders: Map<string, string>;
  isIncomplete: boolean;
  keptPaths: string[];
}

interface ListTreeOptions {
  getLeftOutReason?: (
    folderPath: string,
    files: Map<string, MirrorEntry>,
  ) => Promise<string | null>;
  isSource?: boolean;
  onFailed?: (relativePath: string, reason: string) => void;
  onLeftOut?: (relativePath: string, reason: string) => void;
  realRoot?: string;
  skippedFolders?: string[];
}

const BACKUP_CONTINUATION = "Back Up Now continues it.";

const BACKUP_TARGET_ID = "backup";

const CHANGING_REASON = "It kept changing while it was copied.";

const DATABASE_PREVIOUS_SUFFIX = ".medior-backup-previous";

const DATABASE_STAGED_SUFFIX = ".medior-backup-partial";

const LANCE_HINT_FILE = "latest_version_hint.json";

const LANCE_VERSIONS_FOLDER = "_versions";

const LEFT_OUT_REASONS: Record<string, string> = {
  EACCES: "Windows wouldn't open it, so it was left out.",
  EBUSY: "Another program has it locked, so it was left out.",
};

const LINK_REASON = "It's a link, so it was left out.";

const LISTED_COUNT = 20;

const MARKER_FILE = ".medior-backup.json";

const MARKER_TEMP_PATTERN = /(^|[\\/])\.medior-backup\.json\.[^\\/]+\.tmp$/;

const MONGO_LOCK_FILE = "mongod.lock";

const PART_LEFT_OUT_REASONS: Record<string, string> = {
  EACCES: "Windows wouldn't open part of it, so it was left out.",
  EBUSY: "Another program has part of it locked, so it was left out.",
};

const RUNNING_MONGO_REASON = "Another running MongoDB uses it, so it was left out.";

const TABLE_ATTEMPTS = 3;

const TRANSIENT_DATABASE_PATTERN =
  /^(diagnostic\.data[\\/]|journal[\\/]WiredTiger(Preplog|Tmplog))/i;

const UNAVAILABLE_REASON = "The folder is unavailable.";

const VANISHED_REASON = "It was unavailable when it was due to be copied.";

const WIRED_TIGER_LOCK_FILE = "wiredtiger.lock";

let hasStartedBackup = false;

let isInterruptedBackupChecked = false;

const assertBackupReady = () => {
  const { backup } = getConfig().db;
  const destinations = getBackupDestinations();
  const folders = getBackupFolders();
  const skippedFolders = listSkippedFolders();

  const partialPath = [...backup.folders, ...backup.destinations].find(
    (folderPath) => folderPath.trim() && !path.isAbsolute(folderPath),
  );
  if (partialPath) throw new Error(`${partialPath} isn't a full folder path.`);

  if (!folders.length) throw new Error("Add a folder to back up in Settings first.");
  if (!destinations.length) throw new Error("Add a backup destination in Settings first.");

  for (const destination of destinations) {
    if (folders.some((folder) => getIsOverlapping(folder, destination)))
      throw new Error(
        `Backup destination ${destination} can't be inside a folder it backs up or hold one.`,
      );

    if (
      getHasLinkedFolder(destination) ||
      skippedFolders.some((skipped) => getIsOverlapping(skipped, destination))
    )
      throw new Error(
        `Backup destination ${destination} can't be inside a storage, mirror, linked, scratch, or temp folder or hold one.`,
      );
  }

  for (const folder of folders) {
    const skippedFolder = skippedFolders.find((skipped) => isWithinFolder(skipped, folder));
    if (skippedFolder)
      throw new Error(`${folder} is inside ${skippedFolder}, which backups leave out.`);
  }
};

const getFileStats = async (filePath: string) => {
  try {
    return await fs.stat(filePath, { bigint: true });
  } catch {
    return null;
  }
};

const getIsBackupCopy = async (destination: string, copyFolder: string, copy: FolderTree) => {
  const keys = [...copy.files.keys()].filter((key) => !MARKER_TEMP_PATTERN.test(key));
  const markedFolders = keys
    .filter(getIsMarker)
    .map((key) => path.relative(copyFolder, path.dirname(path.join(copyFolder, key))));

  const segments = path.relative(destination, copyFolder).split(path.sep);

  let isMarked = keys.every((key) => markedFolders.some((folder) => getIsUnder(folder, key)));

  for (let depth = segments.length; !isMarked && depth > 0; depth--)
    isMarked = await checkFileExists(
      path.join(destination, ...segments.slice(0, depth), MARKER_FILE),
    );

  return isMarked;
};

const getIsInDatabase = ({ databaseFolder }: Pick<BackupSource, "databaseFolder">, key: string) =>
  databaseFolder !== null && getIsUnder(databaseFolder, key);

const getIsLockedMongo = async (lockPath: string) => {
  try {
    await (await fs.open(lockPath, "r+")).close();

    return false;
  } catch (error) {
    return error.code !== "ENOENT";
  }
};

const getIsMarker = (key: string) => path.basename(key) === MARKER_FILE;

const getIsOverlapping = (left: string, right: string) =>
  isWithinFolder(left, right) || isWithinFolder(right, left);

const getIsReplacedWhole = (
  { databaseFolder, tables }: Pick<BackupSource, "databaseFolder" | "tables">,
  key: string,
) => getIsInDatabase({ databaseFolder }, key) || tables.some((table) => getIsUnder(table, key));

const getIsTracked = ({ files, folders, keptPaths }: FolderTree, key: string) =>
  files.has(key) || folders.has(key) || keptPaths.some((keptPath) => getIsUnder(keptPath, key));

const getIsUnder = (folder: string, key: string) => {
  const folderKey = folder.toLowerCase();

  return !folderKey || key === folderKey || key.startsWith(`${folderKey}${path.sep}`);
};

const getRealPath = async (folderPath: string) => {
  try {
    return await fs.realpath(folderPath);
  } catch {
    return folderPath;
  }
};

const getTargetFolder = (destination: string, folder: string) => {
  const { root } = path.parse(folder);

  return path.join(
    destination,
    ...root.split(/[:\\/]+/).filter(Boolean),
    path.relative(root, folder),
  );
};

const getTotalSize = (files: BackupFile[]) => files.reduce((total, file) => total + file.size, 0);

const getUnreadableReason = (error: NodeJS.ErrnoException, reasons = LEFT_OUT_REASONS) =>
  error.syscall ? null : (reasons[error.code] ?? null);

const listChangedFiles = (source: BackupSource, target: FolderTree) =>
  [...source.files]
    .filter(([key, file]) => {
      const copy = target.files.get(key);

      return getIsInDatabase(source, key) || !copy || !getIsSameFile(copy, file);
    })
    .map(([, file]) => file);

const listSkippedFolders = () => {
  const { scratchPath } = getConfig().db.fileStorage;

  return [
    ...getStorageRoots(),
    ...getMirrorRoots(),
    ...(scratchPath ? [path.resolve(scratchPath)] : []),
    path.resolve(path.dirname(process.env.CONFIG_PATH), INSTANCE_TEMP_FOLDER),
  ];
};

const listSource = async (
  folder: string,
  callbacks: Pick<ListTreeOptions, "onFailed" | "onLeftOut">,
): Promise<BackupSource> => {
  if (!(await getIsFolder(folder))) throw new Error(UNAVAILABLE_REASON);

  const configuredPath = path.resolve(getConfig().db.path);
  const databasePath = await getRealPath(configuredPath);
  const realFolder = await getRealPath(folder);
  const listedSkips = listSkippedFolders();
  const skippedFolders = [...listedSkips, ...(await Promise.all(listedSkips.map(getRealPath)))];

  const outerSkip = skippedFolders.find((skipped) => isWithinFolder(skipped, realFolder));
  if (outerSkip) throw new Error(`${folder} is inside ${outerSkip}, which backups leave out.`);

  const tree = await listTree(folder, {
    ...callbacks,
    getLeftOutReason: async (folderPath, files) => {
      const realPath = path.join(realFolder, path.relative(folder, folderPath));
      const isRunningMongo =
        files.has(MONGO_LOCK_FILE) &&
        !isWithinFolder(databasePath, realPath) &&
        (await getIsLockedMongo(path.join(folderPath, MONGO_LOCK_FILE)));

      return isRunningMongo ? RUNNING_MONGO_REASON : null;
    },
    isSource: true,
    realRoot: realFolder,
    skippedFolders,
  });

  await readFileStats(folder, tree.files);

  const relativeDatabase = isWithinFolder(databasePath, realFolder)
    ? ""
    : isWithinFolder(realFolder, databasePath)
      ? path.relative(realFolder, databasePath)
      : null;
  const isDatabaseKept =
    !!relativeDatabase &&
    tree.keptPaths.some((keptPath) => getIsUnder(keptPath, relativeDatabase.toLowerCase()));
  const databaseFolder = isDatabaseKept ? null : relativeDatabase;

  const databaseCopies = [
    ...(databaseFolder !== null ? [databaseFolder] : []),
    ...(isWithinFolder(folder, configuredPath) ? [path.relative(folder, configuredPath)] : []),
  ];

  const tables = [...tree.folders.values()]
    .filter((relativePath) => path.basename(relativePath).toLowerCase() === LANCE_VERSIONS_FOLDER)
    .map((relativePath) => path.relative(folder, path.dirname(path.join(folder, relativePath))))
    .filter(
      (table, _, versionedFolders) =>
        !getIsInDatabase({ databaseFolder }, table.toLowerCase()) &&
        !versionedFolders.some(
          (other) => other !== table && getIsUnder(other, table.toLowerCase()),
        ),
    );

  return { ...tree, databaseCopies, databaseFolder, folder, realFolder, tables };
};

const listTree = async (
  root: string,
  {
    getLeftOutReason,
    isSource,
    onFailed,
    onLeftOut,
    realRoot = root,
    skippedFolders = [],
  }: ListTreeOptions = {},
): Promise<FolderTree> => {
  const files = new Map<string, BackupFile>();
  const folders = new Map<string, string>();
  const keptPaths: string[] = [];
  const pending = [""];

  let isIncomplete = false;

  const getIsSkipped = (relativePath: string) =>
    skippedFolders.some(
      (skipped) =>
        isWithinFolder(skipped, path.join(root, relativePath)) ||
        isWithinFolder(skipped, path.join(realRoot, relativePath)),
    );

  const leaveOut = (relativePath: string, reason: string) => {
    keptPaths.push(relativePath);
    onLeftOut?.(relativePath, reason);
  };

  const readFolder = async (folder: string) => {
    const links: string[] = [];

    try {
      const listing = await listFolder(path.join(root, folder), 0n, (name) => links.push(name));

      return { ...listing, links };
    } catch (error) {
      if (!folder || !onFailed) throw error;

      const leftOutReason = getUnreadableReason(error);

      if (leftOutReason) leaveOut(folder, leftOutReason);
      else {
        keptPaths.push(folder);
        onFailed(folder, error.message);
      }

      return null;
    }
  };

  while (pending.length) {
    await runConcurrent(pending.splice(0), MIRROR_CHECKERS, async (folder) => {
      checkBackgroundExecution();

      const folderPath = path.join(root, folder);
      const listing = await readFolder(folder);

      if (listing?.isMissing) {
        if (isSource && !folder) throw new Error(UNAVAILABLE_REASON);

        isIncomplete = true;
        keptPaths.push(folder);
      } else if (listing) {
        const leftOutReason = await getLeftOutReason?.(folderPath, listing.files);

        if (leftOutReason) leaveOut(folder, leftOutReason);
        else {
          for (const name of listing.links) {
            const relativePath = path.join(folder, name);

            if (getIsSkipped(relativePath)) keptPaths.push(relativePath);
            else leaveOut(relativePath, LINK_REASON);
          }

          for (const { mtimeNs, name, size } of listing.files.values()) {
            const relativePath = path.join(folder, name);

            files.set(relativePath.toLowerCase(), { mtimeNs, relativePath, size });
          }

          for (const name of listing.folders.values()) {
            const relativePath = path.join(folder, name);

            if (getIsSkipped(relativePath)) keptPaths.push(relativePath);
            else {
              folders.set(relativePath.toLowerCase(), relativePath);
              pending.push(relativePath);
            }
          }
        }
      }
    });
  }

  return { files, folders, isIncomplete, keptPaths };
};

const readFileStats = async (root: string, files: Map<string, BackupFile>) => {
  await runConcurrent([...files], MIRROR_CHECKERS, async ([key, file]) => {
    checkBackgroundExecution();

    if (path.extname(key) !== ".asar") {
      const stats = await getFileStats(path.join(root, file.relativePath));

      if (stats) files.set(key, { ...file, mtimeNs: stats.mtimeNs, size: Number(stats.size) });
    }
  });
};

const removeExtras = async (
  root: string,
  { files, folders }: FolderTree,
  getIsKept: (key: string) => boolean,
  onRemoved?: (file: BackupFile) => void,
) => {
  const extraFiles = [...files].filter(([key]) => !getIsKept(key)).map(([, file]) => file);
  const extraFolders = [...folders]
    .filter(([key]) => !getIsKept(key))
    .map(([, relativePath]) => relativePath)
    .sort((left, right) => right.length - left.length);

  await runConcurrent(extraFiles, MIRROR_CHECKERS, async (file) => {
    checkBackgroundExecution();

    try {
      await fs.unlink(path.join(root, file.relativePath));
      onRemoved?.(file);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  });

  for (const relativePath of extraFolders) await removeFolderIfEmpty(path.join(root, relativePath));
};

const removeTree = async (folder: string) => {
  await removeExtras(folder, await listTree(folder), () => false);
  await removeFolderIfEmpty(folder);
};

const replaceDatabaseCopy = async (copyPath: string) => {
  const previousPath = `${copyPath}${DATABASE_PREVIOUS_SUFFIX}`;
  const hasPrevious = await getIsFolder(copyPath);

  if (hasPrevious) await fs.rename(copyPath, previousPath);

  try {
    await fs.rename(`${copyPath}${DATABASE_STAGED_SUFFIX}`, copyPath);
  } catch (error) {
    if (hasPrevious) await fs.rename(previousPath, copyPath);

    throw error;
  }

  if (hasPrevious) await removeTree(previousPath);
};

const restoreDatabaseCopy = async (copyPath: string) => {
  const previousPath = `${copyPath}${DATABASE_PREVIOUS_SUFFIX}`;
  const stagedPath = `${copyPath}${DATABASE_STAGED_SUFFIX}`;

  if (await getIsFolder(stagedPath)) await removeTree(stagedPath);

  if (await getIsFolder(previousPath)) {
    if (await getIsFolder(copyPath)) await removeTree(previousPath);
    else await fs.rename(previousPath, copyPath);
  }
};

const writeMarker = async (copyFolder: string, folder: string) => {
  const markerPath = path.join(copyFolder, MARKER_FILE);

  await writeJsonFile(markerPath, { folder });
  await syncMediaFile(markerPath);
};

const backUpFolders = async (operationId: string) => {
  assertBackupReady();

  const destinations = getBackupDestinations();
  const folders = getBackupFolders();

  const copyFailures = { count: 0 };
  const failures = new Map<string, string>();
  const headingBytes = new Map<string, number>();
  const leftOut = new Map<string, string>();
  const startedAt = Date.now();
  const vanishedPaths = new Set<string>();

  let backedUpCount = 0;

  const progress: StorageBackupProgress = {
    bytesPerSecond: 0,
    checkedCount: 0,
    checkedPerSecond: 0,
    copiedBytes: 0,
    copiedCount: 0,
    copyBytes: 0,
    copyCount: 0,
    elapsedMs: 0,
    etaMs: null,
    folder: null,
    folderCount: 0,
    isDatabaseLocked: false,
    kind: "backup",
    phase: "listing",
    removedBytes: 0,
    removedCount: 0,
  };

  const getProgress = () => {
    progress.elapsedMs = Date.now() - startedAt;
    progress.bytesPerSecond = getRunRate(progress.copiedBytes, progress.elapsedMs);
    progress.checkedPerSecond = getRunRate(progress.checkedCount, progress.elapsedMs);
    progress.etaMs = getEtaMs(progress.copyBytes - progress.copiedBytes, progress.bytesPerSecond);
    progress.isDatabaseLocked = getIsDatabaseLocked();

    return { ...progress };
  };

  const addCopies = (files: BackupFile[]) => {
    progress.copyBytes += getTotalSize(files);
    progress.copyCount += files.length;
  };

  const dropCopies = (files: BackupFile[]) => {
    progress.copyBytes -= getTotalSize(files);
    progress.copyCount -= files.length;
  };

  const noteRemoved = ({ size }: BackupFile) => {
    progress.removedBytes += size;
    progress.removedCount++;
  };

  const copyFile = async (
    fromFolder: string,
    toFolder: string,
    { mtimeNs, relativePath, size }: BackupFile,
    isFlushed = false,
  ) => {
    const targetPath = path.join(toFolder, relativePath);
    const stagedPath = path.join(path.dirname(targetPath), `${randomUUID()}.partial`);
    const modifiedAt = new Date(Math.round(Number(mtimeNs) / 1_000_000));

    let copiedBytes = 0;

    try {
      checkBackgroundExecution();

      await copyFileReadAhead(path.join(fromFolder, relativePath), stagedPath, size, (bytes) => {
        progress.copiedBytes += bytes - copiedBytes;
        copiedBytes = bytes;
      });

      if (isFlushed) await syncMediaFile(stagedPath);

      await fs.utimes(stagedPath, modifiedAt, modifiedAt);
      await fs.rename(stagedPath, targetPath);

      progress.copiedCount++;
      progress.copyBytes += copiedBytes - size;
    } catch (error) {
      progress.copiedBytes -= copiedBytes;
      progress.copyBytes -= size;
      progress.copyCount--;

      await fs.rm(stagedPath, { force: true });

      checkBackgroundExecution();
      workSignal.getStore()?.throwIfAborted();

      throw error;
    }
  };

  const copyPlainFile = async (
    { destination, folder, isMove, targetFolder }: BackupPlan,
    file: BackupFile,
  ) => {
    const sourcePath = path.join(folder, file.relativePath);

    try {
      await copyFile(folder, targetFolder, file, isMove);
      copyFailures.count = 0;
    } catch (error) {
      const leftOutReason = getUnreadableReason(error);

      if (leftOutReason) leftOut.set(sourcePath, leftOutReason);
      else if (error.code !== "ENOENT" || (await checkFileExists(sourcePath)))
        failures.set(sourcePath, getCopyFailureReason(error, destination, copyFailures));
      else vanishedPaths.add(sourcePath);
    }
  };

  const copyAddedFiles = async (
    files: BackupFile[],
    copyAddedFile: (file: BackupFile) => Promise<void>,
  ) => {
    const waitingFiles = new Set(files);

    addCopies(files);

    try {
      await runConcurrent(files, STORAGE_TRANSFERS, async (file) => {
        waitingFiles.delete(file);
        await copyAddedFile(file);
      });
    } finally {
      dropCopies([...waitingFiles]);
    }
  };

  const copyTableFiles = async (
    fromFolder: string,
    toFolder: string,
    files: BackupFile[],
    isFlushed: boolean,
  ) => {
    let hasVanished = false;

    await copyAddedFiles(files, async (file) => {
      try {
        await copyFile(fromFolder, toFolder, file, isFlushed);
      } catch (error) {
        if (
          error.code !== "ENOENT" ||
          (await checkFileExists(path.join(fromFolder, file.relativePath)))
        )
          throw error;

        hasVanished = true;
      }
    });

    return !hasVanished;
  };

  const backUpTable = async (
    { changed, folder, isMove, targetFolder }: BackupPlan,
    table: string,
  ) => {
    const fromFolder = path.join(folder, table);
    const toFolder = path.join(targetFolder, table);

    let isCopied = false;

    dropCopies(changed.filter((file) => getIsUnder(table, file.relativePath.toLowerCase())));

    for (let attempt = 0; attempt < TABLE_ATTEMPTS && !isCopied; attempt++) {
      const versions = await listTree(path.join(fromFolder, LANCE_VERSIONS_FOLDER), {
        isSource: true,
      });
      const source = await listTree(fromFolder, { isSource: true });
      const target = await listTree(toFolder);

      const dataFiles = new Map(
        [...source.files].filter(([key]) => !getIsUnder(LANCE_VERSIONS_FOLDER, key)),
      );
      const versionFiles = new Map(
        [...versions.files]
          .filter(([key]) => key !== LANCE_HINT_FILE)
          .map(([, file]) => {
            const relativePath = path.join(LANCE_VERSIONS_FOLDER, file.relativePath);

            return [relativePath.toLowerCase(), { ...file, relativePath }] as const;
          }),
      );

      const listChanged = (files: Map<string, BackupFile>) =>
        [...files]
          .filter(([key, file]) => {
            const copy = target.files.get(key);

            return !copy || !getIsSameFile(copy, file);
          })
          .map(([, file]) => file);

      for (const relativePath of source.folders.values())
        await fs.mkdir(path.join(toFolder, relativePath), { recursive: true });

      isCopied =
        !source.isIncomplete &&
        !versions.isIncomplete &&
        (await copyTableFiles(fromFolder, toFolder, listChanged(dataFiles), isMove)) &&
        (await copyTableFiles(fromFolder, toFolder, listChanged(versionFiles), isMove));

      if (isCopied)
        await removeExtras(
          toFolder,
          target,
          (key) =>
            (!table && key === MARKER_FILE) ||
            dataFiles.has(key) ||
            versionFiles.has(key) ||
            source.folders.has(key) ||
            source.keptPaths.some((keptPath) => getIsUnder(keptPath, key)),
          noteRemoved,
        );
    }

    if (!isCopied) throw new Error(CHANGING_REASON);
  };

  const backUpTables = async (plan: BackupPlan) => {
    for (const table of plan.tables) {
      try {
        await backUpTable(plan, table);
      } catch (error) {
        checkBackgroundExecution();
        workSignal.getStore()?.throwIfAborted();

        if (error.code === "ENOSPC") throw error;

        const leftOutReason = getUnreadableReason(error, PART_LEFT_OUT_REASONS);
        const tablePath = path.join(plan.folder, table);
        const isGone = !(await getIsFolder(tablePath)) && (await getIsFolder(plan.folder));

        if (isGone) vanishedPaths.add(tablePath);
        else if (leftOutReason) leftOut.set(tablePath, leftOutReason);
        else failures.set(tablePath, error.message);
      }
    }
  };

  const backUpDatabase = async ({ changed, databaseFolder, folder, targetFolder }: BackupPlan) => {
    const copiedPaths: string[] = [];
    const copyPath = path.join(targetFolder, databaseFolder);
    const sourceFolder = path.join(folder, databaseFolder);
    const stagedPath = `${copyPath}${DATABASE_STAGED_SUFFIX}`;

    dropCopies(
      changed.filter((file) => getIsUnder(databaseFolder, file.relativePath.toLowerCase())),
    );

    try {
      await fs.mkdir(stagedPath, { recursive: true });

      if (!databaseFolder) await writeMarker(stagedPath, folder);

      await withDatabaseLock(async () => {
        const source = await listTree(sourceFolder, {
          isSource: true,
          onLeftOut: (relativePath) => {
            throw new Error(
              `${path.join(sourceFolder, relativePath)} is a link, so it can't be copied.`,
            );
          },
        });

        if (source.isIncomplete) throw new Error(CHANGING_REASON);

        source.files.delete(WIRED_TIGER_LOCK_FILE);
        await readFileStats(sourceFolder, source.files);

        for (const relativePath of source.folders.values())
          await fs.mkdir(path.join(stagedPath, relativePath), { recursive: true });

        await copyAddedFiles([...source.files.values()], async (file) => {
          try {
            await copyFile(sourceFolder, stagedPath, file);
            copiedPaths.push(path.join(stagedPath, file.relativePath));
          } catch (error) {
            const isUnreadable = error.code === "ENOENT" || !!getUnreadableReason(error);
            const isTransient = TRANSIENT_DATABASE_PATTERN.test(file.relativePath);

            if (!isUnreadable || !isTransient) throw error;
          }
        });
      });

      await runConcurrent(copiedPaths, STORAGE_TRANSFERS, (filePath) => syncMediaFile(filePath));
      await replaceDatabaseCopy(copyPath);
    } catch (error) {
      try {
        await runDetached(() => removeTree(stagedPath));
      } catch (cleanupError) {
        fileLog(`[Storage Backup] ${stagedPath} couldn't be removed: ${cleanupError.message}`, {
          type: "error",
        });
      }

      const leftOutReason = getUnreadableReason(error, PART_LEFT_OUT_REASONS);
      if (!leftOutReason) throw error;

      leftOut.set(sourceFolder, leftOutReason);
    }
  };

  const removeOtherCopies = async (plan: BackupPlan) => {
    const { destination, folder, isIncomplete, targetFolder } = plan;
    const hasVanished = [...vanishedPaths].some((filePath) => isWithinFolder(folder, filePath));

    if (!hasVanished && !isIncomplete && plan.isMove) {
      const newCopy = await listTree(targetFolder);
      if (newCopy.isIncomplete)
        throw new Error(`${targetFolder} became unavailable, so its older copies were kept.`);

      const uncopiedPaths = [...failures.keys(), ...leftOut.keys()]
        .filter((filePath) => isWithinFolder(folder, filePath))
        .map((filePath) => path.relative(folder, filePath));

      const getIsKept = (key: string) =>
        uncopiedPaths.some((uncopiedPath) => getIsUnder(uncopiedPath, key)) ||
        (!getIsReplacedWhole(plan, key) &&
          getIsTracked(plan, key) &&
          !newCopy.files.has(key) &&
          !newCopy.folders.has(key));

      for (const otherDestination of destinations.filter((other) => other !== destination)) {
        const copyFolder = getTargetFolder(otherDestination, folder);
        const copy = await listTree(copyFolder);

        if (copy.files.size && (await getIsBackupCopy(otherDestination, copyFolder, copy))) {
          fileLog(`[Storage Backup] Removing ${copyFolder}, now backed up to ${destination}.`);

          const isAnyKept = [...copy.files.keys()].some(
            (key) => !getIsMarker(key) && getIsKept(key),
          );

          await removeExtras(copyFolder, copy, (key) => getIsMarker(key) || getIsKept(key));

          if (!isAnyKept) await removeExtras(copyFolder, copy, getIsKept);

          await removeEmptiedFolders(new Set([copyFolder]), [otherDestination]);
        }
      }
    }
  };

  const backUpFolder = async (plan: BackupPlan) => {
    const { changed, databaseFolder, files, folders, target, targetFolder } = plan;

    copyFailures.count = 0;
    progress.folder = plan.folder;

    if (databaseFolder === "") await backUpDatabase(plan);
    else {
      await fs.mkdir(targetFolder, { recursive: true });

      if (!target.files.has(MARKER_FILE)) await writeMarker(targetFolder, plan.folder);

      for (const [key, relativePath] of target.folders)
        if (files.has(key)) await removeTree(path.join(targetFolder, relativePath));

      for (const [key, relativePath] of folders) {
        if (!target.folders.has(key) && !getIsInDatabase(plan, key)) {
          const folderPath = path.join(targetFolder, relativePath);

          if (target.files.has(key)) await fs.unlink(folderPath);

          await fs.mkdir(folderPath, { recursive: true });
        }
      }

      const plainFiles = changed.filter(
        (file) => !getIsReplacedWhole(plan, file.relativePath.toLowerCase()),
      );

      await runConcurrent(plainFiles, STORAGE_TRANSFERS, (file) => copyPlainFile(plan, file));
      await backUpTables(plan);

      if (databaseFolder !== null) await backUpDatabase(plan);

      if (!(await getIsFolder(plan.folder))) throw new Error(UNAVAILABLE_REASON);

      for (const filePath of vanishedPaths) {
        const isBack = isWithinFolder(plan.folder, filePath) && (await checkFileExists(filePath));

        if (isBack) failures.set(filePath, VANISHED_REASON);
      }

      await removeExtras(
        targetFolder,
        target,
        (key) => key === MARKER_FILE || getIsReplacedWhole(plan, key) || getIsTracked(plan, key),
        noteRemoved,
      );
    }

    await removeOtherCopies(plan);

    if (!leftOut.has(plan.folder)) backedUpCount++;
  };

  const planFolder = async (folder: string): Promise<BackupPlan> => {
    const placements: BackupPlacement[] = [];
    const source = await listSource(folder, {
      onFailed: (relativePath, reason) => failures.set(path.join(folder, relativePath), reason),
      onLeftOut: (relativePath, reason) => leftOut.set(path.join(folder, relativePath), reason),
    });
    const sourceDisks = await getDiskIds(source.realFolder);

    progress.checkedCount += source.files.size;
    progress.folderCount += source.folders.size + 1;

    for (const destination of destinations) {
      const isOnSourceDisk = (await getDiskIds(destination)).some((disk) =>
        sourceDisks.includes(disk),
      );

      if (!isOnSourceDisk) {
        const targetFolder = getTargetFolder(destination, folder);

        for (const databaseCopy of source.databaseCopies)
          await restoreDatabaseCopy(path.join(targetFolder, databaseCopy));

        const hasCopy = await getIsFolder(targetFolder);
        const target = await listTree(targetFolder);
        if (!(await getIsBackupCopy(destination, targetFolder, target)))
          throw new Error(
            `${targetFolder} holds files no backup made. Move them, or pick another destination.`,
          );

        const changed = listChangedFiles(source, target);
        const copyBytes = getTotalSize(changed);
        const volumeKey = (await getDriveIdentity(destination))?.volumeKey ?? destination;
        const { bytesLeft } = await getStorageSpace(destination);

        if (bytesLeft - (headingBytes.get(volumeKey) ?? 0) > copyBytes)
          placements.push({
            changed,
            copyBytes,
            destination,
            hasCopy,
            target,
            targetFolder,
            volumeKey,
          });
      }
    }

    const [current] = placements
      .filter(({ hasCopy }) => hasCopy)
      .sort((left, right) => left.copyBytes - right.copyBytes);
    const placement = current ?? placements[0];
    if (!placement) throw new Error("No backup destination on another disk has room for it.");

    headingBytes.set(
      placement.volumeKey,
      (headingBytes.get(placement.volumeKey) ?? 0) + placement.copyBytes,
    );
    addCopies(placement.changed);

    const otherCopies = await Promise.all(
      destinations
        .filter((destination) => destination !== placement.destination)
        .map((destination) => getIsFolder(getTargetFolder(destination, folder))),
    );

    return { ...source, ...placement, isMove: otherCopies.some(Boolean) };
  };

  const runForFolder = async (folder: string, run: () => Promise<void>, destination?: string) => {
    try {
      await run();
    } catch (error) {
      checkBackgroundExecution();
      workSignal.getStore()?.throwIfAborted();

      failures.set(
        folder,
        error.code === "ENOSPC" ? `The drive of ${destination} is full.` : error.message,
      );
    }
  };

  await trackStorageProgress(operationId, getProgress, async () => {
    const plans: BackupPlan[] = [];

    for (const destination of destinations) {
      if (!(await getIsFolder(path.parse(destination).root)))
        throw new Error(`The drive of the backup destination ${destination} is unavailable.`);
    }

    for (const folder of folders)
      await runForFolder(folder, async () => {
        plans.push(await planFolder(folder));
      });

    if (plans.length) progress.phase = "copying";

    for (const [index, plan] of plans.entries()) {
      await runForFolder(plan.folder, () => backUpFolder(plan), plan.destination);

      progress.copyBytes = progress.copiedBytes;
      progress.copyCount = progress.copiedCount;
      addCopies(plans.slice(index + 1).flatMap(({ changed }) => changed));
    }
  });

  const message = [
    `Backed up ${getCountLabel(backedUpCount, "folder")}, copying ${getCountLabel(progress.copiedCount, "file")} (${Fmt.bytes(progress.copiedBytes)}) and removing ${Fmt.commas(progress.removedCount)}.`,
    leftOut.size ? `${getCountLabel(leftOut.size, "item")} left out.` : null,
  ]
    .filter(Boolean)
    .join(" ");

  return {
    error: failures.size
      ? `${getCountLabel(failures.size, "item")} couldn't be backed up. ${message}`
      : null,
    listed: [...failures, ...leftOut]
      .slice(0, LISTED_COUNT)
      .map(([targetId, reason]) => ({ message: `${targetId}: ${reason}`, targetId })),
    message,
  };
};

const processStorageBackup = async () => {
  hasStartedBackup = true;

  while (canRunBackgroundQueues()) {
    let operation: BackgroundOperationSchema;

    try {
      operation = await findQueuedBackgroundOperation("storageBackup", 1);
      if (!operation) return;

      backgroundExecution.getStore().operationId = operation.id;

      if (operation.status === "PENDING")
        await setBackgroundOperationStatus(operation.id, "RUNNING", { message: null });

      const { error, listed, message } = await backUpFolders(operation.id);

      checkBackgroundExecution();

      if (listed.length) await addBackgroundOperationFailures(operation.id, listed);

      if (error) await setBackgroundOperationStatus(operation.id, "ERROR", { error });
      else
        await setBackgroundOperationStatus(operation.id, "COMPLETE", {
          message,
          processedCount: 1,
          targetIds: [],
        });
    } catch (error) {
      if (!canRunBackgroundQueues()) return;

      if (!operation) throw error;

      await setBackgroundOperationStatus(operation.id, "ERROR", { error: error.message });
    }
  }
};

export const markInterruptedStorageBackup = async () => {
  if (isInterruptedBackupChecked || hasStartedBackup) return;

  await markInterruptedBackgroundOperations(
    "storageBackup",
    () => hasStartedBackup,
    () => BACKUP_CONTINUATION,
  );

  isInterruptedBackupChecked = true;
};

export const measureFolder = async (folderPath: string) => {
  if (!(await getIsFolder(folderPath))) return null;

  const { files } = await listTree(folderPath);

  await readFileStats(folderPath, files);

  return getTotalSize([...files.values()]);
};

export const queueStorageBackup = () =>
  backgroundExecution.exit(async () => {
    assertBackupReady();

    await queueBackgroundOperation({
      label: "Backup",
      targetIds: [BACKUP_TARGET_ID],
      type: "storageBackup",
    });

    runStorageBackup();
  });

export const runStorageBackup = makeBackgroundOperationRunner(
  "storage backup",
  processStorageBackup,
  false,
  false,
);
