import { useEffect, useState } from "react";
import { Chip, Comp, Text, View } from "medior/components";
import { formatDate } from "medior/components/drawer/activity-meta";
import { useStores } from "medior/store";
import { useCancellableLoad } from "medior/utils/client";
import { Fmt } from "medior/utils/common";
import { rpc } from "medior/utils/server";
import { Warning } from "./warning";

type MirrorStatusData = Awaited<ReturnType<typeof rpc.getMirrorStatus>>["data"];

/** Whether files are still waiting for the mirror, then when it last synced and when the files it copies last changed, loaded again as storage passes move on. */
export const MirrorStatus = Comp(() => {
  const stores = useStores();

  const load = useCancellableLoad();

  const [status, setStatus] = useState<MirrorStatusData>(null);

  const progressKey = stores.home.getStorageProgressKey();

  useEffect(() => {
    load.run(async (signal) => {
      const res = await rpc.getMirrorStatus(undefined, { signal });
      if (!res.success) throw new Error(res.error);

      signal.throwIfAborted();
      setStatus(res.data);
    });
  }, [progressKey]);

  if (!status) return null;

  const dates = (
    [
      ["Synced", status.syncCompletedAt],
      ["Started", status.syncStartedAt],
      ["Imported", status.importedAt],
      ["Changed", status.changedAt],
      ["Deleted", status.deletedAt],
    ] as const
  ).filter(([, date]) => date);

  return (
    <View row align="center" wrap="wrap" spacing="0.8rem">
      {status.pendingCount > 0 ? (
        <View row align="center" spacing="0.4rem">
          <Warning text="Out of Sync" />

          <Chip label={Fmt.commas(status.pendingCount)} />
        </View>
      ) : (
        <Text preset="sub-text" fontSize="0.8em">
          {"In Sync"}
        </Text>
      )}

      {dates.map(([label, date]) => (
        <Text key={label} preset="sub-text" fontSize="0.8em">
          {`${label} ${formatDate(date)}`}
        </Text>
      ))}
    </View>
  );
});
