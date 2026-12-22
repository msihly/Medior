import { useEffect, useRef, useState } from "react";
import {
  Chip,
  Comp,
  DASHBOARD_HOVER_ONLY_CLASS,
  DashboardCard,
  IconButton,
  Settings,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { derefMobx, makeClasses, useCancellableLoad } from "medior/utils/client";
import {
  CAPPED_REPAIR_COUNTS,
  durationToSeconds,
  Fmt,
  REPAIR_COUNT_CAP,
  RepairCountKey,
} from "medior/utils/common";
import { rpc } from "medior/utils/server";
import { CardControls, DashboardCardContentProps } from "../card-parts";
import { useCardActions, useCardInView } from "../hooks";
import { REPAIR_COUNTS } from "./repair-counts";
import { StatRow } from "./stat-row";

export const RepairCard = Comp(({ card }: DashboardCardContentProps) => {
  const stores = useStores();
  const store = stores.home.settings.repair;

  const { css } = useClasses(null);

  const load = useCancellableLoad();

  const [backlog, setBacklog] = useState<Partial<Record<RepairCountKey, number>>>({});

  const cardRef = useRef<HTMLDivElement>(null);

  const isInView = useCardInView(cardRef);

  const { handleConfigure } = useCardActions(card);

  const counts = card.repairCounts ?? REPAIR_COUNTS.map(({ key }) => key);
  const shownCounts = REPAIR_COUNTS.filter(({ key }) => counts.includes(key));

  const loadBacklog = () =>
    load.run(async (signal) => {
      const results = await Promise.allSettled(
        derefMobx(counts).map(async (count: RepairCountKey) => {
          const res = await rpc.getRepairCount(
            {
              audioVectorMaxDuration: durationToSeconds(card.audioVectorMaxDuration ?? "") || null,
              count,
              transcriptionMaxDuration:
                durationToSeconds(card.transcriptionMaxDuration ?? "") || null,
            },
            { signal },
          );
          if (!res.success) throw new Error(res.error);

          signal.throwIfAborted();
          setBacklog((prev) => ({ ...prev, [count]: res.data }));
        }),
      );

      const failure = results.find(
        (result): result is PromiseRejectedResult => result.status === "rejected",
      );
      if (failure) throw failure.reason;
    });

  useEffect(() => {
    if (isInView) loadBacklog();
  }, [isInView, card.audioVectorMaxDuration, card.repairCounts, card.transcriptionMaxDuration]);

  const handleOpen = () => store.setIsOpen(true);

  return (
    <DashboardCard
      ref={cardRef}
      title={card.title}
      headerLeftNode={
        <IconButton
          name="OpenInNew"
          tooltip="Open Database Repair"
          onClick={handleOpen}
          className={DASHBOARD_HOVER_ONLY_CLASS}
        />
      }
      headerRightNode={
        <CardControls onConfigure={handleConfigure}>
          <IconButton
            name="Refresh"
            tooltip="Refresh"
            onClick={loadBacklog}
            disabled={load.isLoading}
          />
        </CardControls>
      }
    >
      <View flex={1} minHeight={0} overflow="hidden auto" className={css.rows}>
        <Settings.LabelColumns>
          {shownCounts.map(({ description, key, label }) => (
            <StatRow key={key} label={label} tooltip={description}>
              <Chip
                label={
                  !(key in backlog)
                    ? "--"
                    : CAPPED_REPAIR_COUNTS.includes(key) && backlog[key] >= REPAIR_COUNT_CAP
                      ? `${Fmt.commas(REPAIR_COUNT_CAP)}+`
                      : Fmt.commas(backlog[key])
                }
                width="5rem"
              />
            </StatRow>
          ))}
        </Settings.LabelColumns>
      </View>
    </DashboardCard>
  );
});

const useClasses = makeClasses({
  rows: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(13rem, 1fr))",
    alignContent: "start",
    gap: "0.3rem 1rem",
  },
});
