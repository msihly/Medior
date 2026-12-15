import { AsyncLocalStorage } from "async_hooks";
import { serverShutdownSignal } from "trabecula/utils/process";
import { waitForWork, workSignal } from "medior/utils/server/work-signal";
import { backgroundExecution, checkBackgroundExecution } from "./background-execution";
import { metadataWork } from "./metadata-context";

export const metadataMutation = new AsyncLocalStorage<{ active: boolean }>();
let pendingMutation: Promise<void> = Promise.resolve();

export const runDetached = <T>(run: () => T) =>
  metadataMutation.exit(() =>
    metadataWork.exit(() => backgroundExecution.exit(() => workSignal.exit(run))),
  );

export const withMetadataMutation = async <T>(run: () => Promise<T>): Promise<T> => {
  checkBackgroundExecution();
  workSignal.getStore()?.throwIfAborted();

  if (metadataMutation.getStore()?.active) return run();

  const previous = pendingMutation;
  let release: () => void;
  const owner = { active: true };

  const completed = new Promise<void>((resolve) => {
    release = resolve;
  });

  pendingMutation = previous.then(() => completed);

  try {
    await waitForWork(previous, [serverShutdownSignal, workSignal.getStore()]);
    checkBackgroundExecution();
    workSignal.getStore()?.throwIfAborted();

    return await metadataMutation.run(owner, run);
  } finally {
    owner.active = false;
    release();
  }
};
