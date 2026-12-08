import { useEffect, useState } from "react";
import { GetDiskStatsOutput } from "medior/_generated/server";
import { Chip, Comp, Icon, IconName, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, CssColor } from "medior/utils/client";
import { Fmt } from "medior/utils/common";
import { rpc } from "medior/utils/server";

type DiskStats = Awaited<GetDiskStatsOutput>["data"];

interface Status {
  color: CssColor;
  icon: IconName;
  label: string;
}

const STATUSES: Record<string, Status> = {
  AT_THRESHOLD: {
    color: colors.custom.red,
    icon: "Error",
    label: "Threshold Reached",
  },
  NEAR_THRESHOLD: {
    color: colors.custom.orange,
    icon: "Warning",
    label: "Near Threshold",
  },
  OFFLINE: {
    color: colors.custom.red,
    icon: "Error",
    label: "Offline",
  },
  ONLINE: {
    color: colors.custom.green,
    icon: "CheckCircle",
    label: "Online",
  },
};

export interface DiskStatusProps {
  diskPath: string;
  /** Fill ratio that marks the disk as full. Omitted for disks without a storage threshold. */
  threshold?: number;
}

export const DiskStatus = Comp(({ diskPath, threshold }: DiskStatusProps) => {
  const stores = useStores();

  const [diskStats, setDiskStats] = useState<DiskStats>(undefined);
  const [isOffline, setIsOffline] = useState(false);

  const percentFilled = diskStats?.fill;
  const isAtThreshold = threshold !== undefined && percentFilled >= threshold;
  const isNearThreshold = threshold !== undefined && percentFilled >= threshold - 0.1;
  // Storage work saves its progress as it moves files, so the drive is read again with each save.
  const storageProgressKey = stores.home.getStorageProgressKey();
  const status = isOffline
    ? STATUSES.OFFLINE
    : isAtThreshold
      ? STATUSES.AT_THRESHOLD
      : isNearThreshold
        ? STATUSES.NEAR_THRESHOLD
        : STATUSES.ONLINE;

  useEffect(() => {
    setDiskStats(undefined);
    setIsOffline(false);
  }, [diskPath]);

  useEffect(() => {
    let isCurrent = true;

    (async () => {
      if (diskPath) {
        try {
          const res = await rpc.getDiskStats({ diskPath });
          if (!res.success) throw new Error(res.error);

          if (isCurrent) {
            setDiskStats(res.data);
            setIsOffline(false);
          }
        } catch (err) {
          if (isCurrent) setIsOffline(true);
          console.error(err);
        }
      } else if (isCurrent) setIsOffline(true);
    })();

    return () => {
      isCurrent = false;
    };
  }, [diskPath, storageProgressKey]);

  return (
    <View row align="center" width="17rem" spacing="0.5rem">
      <Icon name={status.icon} color={status.color} />

      {isOffline ? (
        <Text color={status.color} fontWeight={500}>
          {status.label}
        </Text>
      ) : !diskStats ? (
        <Text color={colors.custom.lightGrey}>{"Loading..."}</Text>
      ) : (
        <View row align="center" spacing="1rem">
          <Text color={status.color} fontWeight={500} width="4rem">
            {`${(percentFilled * 100).toFixed(2)}%`}
          </Text>

          <Chip label={Fmt.bytes(diskStats.bytesLeft)} denominator={Fmt.bytes(diskStats.size)} />
        </View>
      )}
    </View>
  );
});
