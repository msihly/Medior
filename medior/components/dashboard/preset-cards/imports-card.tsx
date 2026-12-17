import { useEffect, useRef, useState } from "react";
import {
  Button,
  Chip,
  Comp,
  DASHBOARD_HOVER_ONLY_CLASS,
  DashboardCard,
  IconButton,
  Settings,
  Text,
  UniformList,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, toast, useCancellableLoad } from "medior/utils/client";
import { dayjs, Fmt, getCountLabel } from "medior/utils/common";
import { rpc } from "medior/utils/server";
import { CardControls, DashboardCardContentProps } from "../card-parts";
import { useCardActions, useCardInView } from "../hooks";
import { RESULT_STATUSES, ResultStatusCounts } from "./import-status";
import { ImportStatusChips } from "./import-status-chips";
import { StatRow } from "./stat-row";

interface ImportStats {
  pendingBatchCount: number;
  pendingFileCount: number;
  todayStatusCounts: ResultStatusCounts;
  weekStatusCounts: ResultStatusCounts;
}

export const ImportsCard = Comp(({ card }: DashboardCardContentProps) => {
  const stores = useStores();
  const store = stores.import.manager;

  const [stats, setStats] = useState<ImportStats>(null);

  const cardRef = useRef<HTMLDivElement>(null);

  const isInView = useCardInView(cardRef);

  const load = useCancellableLoad();

  const { handleConfigure, handleRemove } = useCardActions(card);

  const activeBatch = store.activeBatch;

  useEffect(() => {
    if (!isInView) return;

    load.run(async (signal) => {
      const today = dayjs().startOf("day").toISOString();
      const weekAgo = dayjs().subtract(7, "day").toISOString();

      const [pendingRes, recentRes] = await Promise.all([
        rpc.listFileImportBatch(
          { args: { filter: { isCompleted: false, isReady: true }, withCount: false } },
          { signal },
        ),
        rpc.listFileImportBatch(
          {
            args: {
              filter: { completedAt: { $gte: weekAgo }, isCompleted: true },
              withCount: false,
            },
          },
          { signal },
        ),
      ]);
      if (!pendingRes.success) throw new Error(pendingRes.error);
      if (!recentRes.success) throw new Error(recentRes.error);

      const recent = recentRes.data.items;

      const countsRes = await rpc.getImportBatchStatusCounts(
        { ids: recent.map(({ id }) => id) },
        { signal },
      );
      if (!countsRes.success) throw new Error(countsRes.error);

      const countStatuses = (batches: typeof recent) =>
        Object.fromEntries(
          RESULT_STATUSES.map((status) => [
            status,
            batches.reduce(
              (sum, { id }) => sum + (countsRes.data[id]?.statusCounts[status] ?? 0),
              0,
            ),
          ]),
        ) as ResultStatusCounts;

      signal.throwIfAborted();
      setStats({
        pendingBatchCount: pendingRes.data.items.length,
        pendingFileCount: pendingRes.data.items.reduce((sum, batch) => sum + batch.fileCount, 0),
        todayStatusCounts: countStatuses(recent.filter(({ completedAt }) => completedAt >= today)),
        weekStatusCounts: countStatuses(recent),
      });
    });
  }, [isInView, store.isImporting, activeBatch?.id]);

  const handleOpen = () => stores.home.openView("imports");

  const handleRun = async () => {
    const res = await store.runImporter();
    if (!res.success) toast.error(res.error);
  };

  return (
    <DashboardCard
      ref={cardRef}
      title={card.title}
      onRemove={handleRemove}
      headerLeftNode={
        <IconButton
          name="OpenInNew"
          tooltip="Open Import Manager"
          onClick={handleOpen}
          className={DASHBOARD_HOVER_ONLY_CLASS}
        />
      }
      headerRightNode={<CardControls onConfigure={handleConfigure} />}
    >
      <View column flex={1} minHeight={0} overflow="hidden auto" spacing="0.3rem">
        <Settings.LabelColumns>
          <StatRow
            label={
              <Chip
                label={store.isImporting ? "Importing" : store.isPaused ? "Paused" : "Idle"}
                bgColor={store.isPaused ? colors.custom.orange : undefined}
                width="6rem"
              />
            }
          >
            {stats && (
              <>
                <UniformList row flex={1} spacing="0.5rem">
                  <Chip
                    label={`${Fmt.commas(stats.pendingBatchCount)} ${stats.pendingBatchCount === 1 ? "batch" : "batches"}`}
                  />

                  <Chip label={getCountLabel(stats.pendingFileCount, "file")} />
                </UniformList>

                {!store.isImporting && stats.pendingBatchCount > 0 && (
                  <Button icon="PlayArrow" tooltip="Run Importer" onClick={handleRun} />
                )}
              </>
            )}
          </StatRow>

          {activeBatch && (
            <StatRow label="Batch">
              <Chip
                label={Fmt.commas(activeBatch.processedCount)}
                denominator={Fmt.commas(activeBatch.fileCount)}
              />

              <Text preset="sub-text" flex={1} minWidth={0} overflow="hidden" fontSize="0.85em">
                {activeBatch.collectionTitle || activeBatch.rootFolderPath}
              </Text>
            </StatRow>
          )}

          {stats && (
            <>
              <StatRow label="Today">
                <ImportStatusChips counts={stats.todayStatusCounts} />
              </StatRow>

              <StatRow label="This week">
                <ImportStatusChips counts={stats.weekStatusCounts} />
              </StatRow>
            </>
          )}
        </Settings.LabelColumns>
      </View>
    </DashboardCard>
  );
});
