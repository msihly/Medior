import {
  Card,
  Chip,
  Comp,
  Detail,
  Icon,
  IconName,
  ProgressBar,
  Text,
  View,
} from "medior/components";
import { LowerResolutionStore, useStores } from "medior/store";
import { colors, CssColor } from "medior/utils/client";
import { Fmt } from "medior/utils/common";
import { SearchButtons } from "./search-buttons";

export const getDuplicateSearchProgress = (store: LowerResolutionStore) => {
  const indexProgress = store.indexBuildProgress;

  if (indexProgress?.stage === "vectors")
    return {
      denominator: Fmt.commas(indexProgress.total),
      label: Fmt.commas(indexProgress.processed),
    };
  else if (typeof indexProgress?.percent === "number")
    return { label: `${Math.round(indexProgress.percent)}%` };
  else if (store.isBuildingIndex) return null;
  else if (store.displayStatus === "grouping" || store.displayStatus === "groupingPaused")
    return { denominator: Fmt.commas(store.matched), label: Fmt.commas(store.grouped) };
  else if (store.isScanning)
    return {
      denominator: store.total ? Fmt.commas(store.total) : null,
      label: Fmt.commas(store.processed),
    };
  else return null;
};

export const getDuplicateSearchStatus = (store: LowerResolutionStore) => {
  const statuses: Record<
    typeof store.displayStatus | "building" | "noIndex",
    { color: CssColor; icon: IconName; label: string }
  > = {
    building: {
      color: colors.custom.blue,
      icon: "Autorenew",
      label:
        store.indexBuildProgress?.stage === "vectors" ? "Generating vectors…" : "Building index…",
    },
    complete: { color: colors.custom.green, icon: "CheckCircle", label: "Search complete" },
    error: { color: colors.custom.red, icon: "Error", label: "Search stopped" },
    grouping: { color: colors.custom.blue, icon: "Autorenew", label: "Grouping…" },
    groupingPaused: { color: colors.custom.orange, icon: "Pause", label: "Grouping paused" },
    idle: { color: colors.custom.lightGrey, icon: "ImageSearch", label: "Ready to search" },
    noIndex: { color: colors.custom.orange, icon: "Warning", label: "Search index needed" },
    paused: { color: colors.custom.orange, icon: "Pause", label: "Search paused" },
    running: {
      color: colors.custom.blue,
      icon: "Autorenew",
      label: store.cancelRequested ? "Pausing…" : "Searching…",
    },
  };

  return statuses[
    store.isBuildingIndex ? "building" : !store.hasSearchIndex ? "noIndex" : store.displayStatus
  ];
};

export const SearchStatus = Comp(() => {
  const stores = useStores();
  const store = stores.file.lowerResolution;

  const isGroupingShown =
    store.displayStatus === "grouping" || store.displayStatus === "groupingPaused";
  const remainingSeconds =
    store.rate > 0 && store.total > store.processed
      ? (store.total - store.processed) / store.rate
      : null;
  const progress = isGroupingShown
    ? { denominator: store.matched, numerator: store.grouped }
    : store.isScanning || (store.status !== "idle" && !!store.total)
      ? { denominator: store.total, numerator: store.processed }
      : null;
  const indexProgress = store.isBuildingIndex ? getDuplicateSearchProgress(store) : null;
  const status = getDuplicateSearchStatus(store);

  return (
    <Card header="Search" flex={1} justify="center" minWidth={0} spacing="0.5rem">
      <View row align="center" justify="space-between" spacing="1rem">
        <View row align="center" minWidth={0} spacing="2rem">
          <View row align="center" spacing="0.5rem">
            <Icon name={status.icon} size="1.4em" color={status.color} />

            <Text bold>{status.label}</Text>
          </View>

          {indexProgress && <Detail label="Progress" value={<Chip {...indexProgress} />} />}

          {store.status !== "idle" && (
            <>
              <Detail
                label="Files Searched"
                value={
                  <Chip
                    label={Fmt.commas(store.processed)}
                    denominator={store.total ? `~${Fmt.commas(store.total)}` : null}
                  />
                }
              />

              {store.isScanning && (
                <Detail label="Speed" value={`${Fmt.commas(Math.round(store.rate))} files/s`} />
              )}

              {store.isScanning && remainingSeconds !== null && (
                <Detail
                  label="Time Left"
                  value={`~${Math.floor(remainingSeconds / 3600)}h ${Math.floor((remainingSeconds % 3600) / 60)}m`}
                />
              )}

              <Detail label="Files With Matches" value={Fmt.commas(store.matched)} />

              {isGroupingShown && (
                <Detail
                  label="Grouped"
                  value={
                    <Chip
                      label={Fmt.commas(store.grouped)}
                      denominator={Fmt.commas(store.matched)}
                    />
                  }
                />
              )}

              {!store.isScanning && <Detail label="Groups Found" value={Fmt.commas(store.found)} />}
            </>
          )}
        </View>

        <View row flex="none" spacing="0.5rem">
          <SearchButtons />
        </View>
      </View>

      {progress && (
        <ProgressBar
          {...progress}
          variant={progress.denominator ? "determinate" : "indeterminate"}
          viewProps={{ flex: "none" }}
        />
      )}
    </Card>
  );
});
