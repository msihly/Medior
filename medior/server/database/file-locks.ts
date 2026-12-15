import { AsyncLocalStorage } from "async_hooks";
import { Fmt } from "medior/utils/common";
import { socket } from "medior/utils/server";
import { backgroundExecution } from "./background-execution";
import { metadataMutation } from "./metadata-mutations";

export interface FileLockOwner {
  id: string;
  label: string;
}

const fileLocks = new Map<string, FileLockOwner>();
const lockOwner = new AsyncLocalStorage<string>();
const pendingUpdates = new Map<string, string | null>();
let flushTimer: ReturnType<typeof setTimeout> = null;

const flushUpdates = () => {
  const fileIdsByLabel = new Map<string | null, string[]>();

  flushTimer = null;

  for (const [fileId, label] of pendingUpdates) {
    if (!fileIdsByLabel.has(label)) fileIdsByLabel.set(label, []);
    fileIdsByLabel.get(label).push(fileId);
  }

  pendingUpdates.clear();

  for (const [label, fileIds] of fileIdsByLabel)
    socket.emit("onFileLocksUpdated", { fileIds, label });
};

const queueUpdates = (fileIds: string[], label: string | null) => {
  if (!fileIds.length) return;

  for (const fileId of fileIds) pendingUpdates.set(fileId, label);

  flushTimer ??= setTimeout(flushUpdates, 250);
};

const throwIfLocked = (fileIds: string[], ownerId: string) => {
  const countsByLabel = new Map<string, number>();
  let count = 0;

  for (const fileId of fileIds) {
    const owner = fileLocks.get(fileId);

    if (owner && owner.id !== ownerId) {
      countsByLabel.set(owner.label, (countsByLabel.get(owner.label) ?? 0) + 1);
      count++;
    }
  }

  if (count)
    throw new Error(
      `${count === 1 ? "1 file is" : `${Fmt.commas(count)} files are`} locked by ${[...countsByLabel.keys()].join(" and ")} until ${count === 1 ? "it is" : "they are"} processed.`,
    );
};

export const assertFilesUnlocked = (fileIds: string[]) => {
  if (metadataMutation.getStore()?.active || backgroundExecution.getStore()) return;

  throwIfLocked(fileIds, lockOwner.getStore());
};

export const assertRequestFilesUnlocked = (fileIds: string[]) =>
  throwIfLocked(fileIds, lockOwner.getStore());

export const getFileLocks = () => {
  const fileIdsByLabel = new Map<string, string[]>();

  for (const [fileId, { label }] of fileLocks) {
    if (!fileIdsByLabel.has(label)) fileIdsByLabel.set(label, []);
    fileIdsByLabel.get(label).push(fileId);
  }

  return [...fileIdsByLabel].map(([label, fileIds]) => ({ fileIds, label }));
};

export const getForeignFileLock = (fileId: string) => {
  const owner = fileLocks.get(fileId);

  return owner && owner.id !== lockOwner.getStore() ? owner.label : null;
};

export const getIsLockedBy = (ownerId: string, fileId: string) =>
  fileLocks.get(fileId)?.id === ownerId;

export const lockFiles = (owner: FileLockOwner, fileIds: string[]) => {
  throwIfLocked(fileIds, owner.id);

  const locked = [...new Set(fileIds)].filter((fileId) => !fileLocks.has(fileId));

  for (const fileId of locked) fileLocks.set(fileId, owner);

  queueUpdates(locked, owner.label);
};

export const runAsLockOwner = <T>(ownerId: string, run: () => Promise<T>) =>
  lockOwner.run(ownerId, run);

export const runOutsideLockOwner = <T>(run: () => T) => lockOwner.exit(run);

export const unlockFiles = (ownerId: string, fileIds?: string[]) => {
  const unlocked = [...new Set(fileIds ?? fileLocks.keys())].filter(
    (fileId) => fileLocks.get(fileId)?.id === ownerId,
  );

  for (const fileId of unlocked) fileLocks.delete(fileId);

  queueUpdates(unlocked, null);
};
