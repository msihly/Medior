import { useEffect, useState } from "react";
import { Chip, Comp, Text, TooltipWrapper, View } from "medior/components";
import { useStores } from "medior/store";
import { useCancellableLoad } from "medior/utils/client";
import { dayjs, Fmt } from "medior/utils/common";
import { rpc } from "medior/utils/server";
import { Warning } from "./warning";

type MirrorStatusData = Awaited<ReturnType<typeof rpc.getMirrorStatus>>["data"];

/** Whether files are still waiting for the mirror, and how long ago it last synced, loaded again as storage passes move on. */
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

      {status.syncCompletedAt && (
        <TooltipWrapper tooltip="Synced">
          <Chip label={dayjs(status.syncCompletedAt).fromNow()} icon="Sync" />
        </TooltipWrapper>
      )}
    </View>
  );
});
