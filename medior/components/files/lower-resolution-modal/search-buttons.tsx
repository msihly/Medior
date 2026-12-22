import { Button, Comp } from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { Fmt } from "medior/utils/common";

export const SearchButtons = Comp(({ isCompact = false }: { isCompact?: boolean }) => {
  const stores = useStores();
  const store = stores.file.lowerResolution;

  const isGroupingShown =
    store.displayStatus === "grouping" || store.displayStatus === "groupingPaused";
  const isResumable = store.status === "paused" || store.status === "error";
  const needsIndex = store.isBuildingIndex || !store.hasSearchIndex;
  const isRepairRunning = stores.home.settings.repair.isRunning;
  const buildLabel = store.isBuildingIndex ? "Building…" : "Build Index";
  const pauseLabel = store.cancelRequested ? "Pausing…" : "Pause";
  const scanLabel = store.isStarting
    ? "Starting…"
    : isResumable
      ? "Resume"
      : store.status === "complete"
        ? "Search Again"
        : "Find Duplicates";

  const handleBuildIndex = async () => {
    const res = await store.buildSearchIndex();
    if (!res.success) toast.error(res.error);
  };

  const handleGroupingToggle = async () => {
    const res = store.isGrouping ? await store.pauseGrouping() : await store.resumeGrouping();
    if (!res.success) toast.error(res.error);
  };

  return (
    <>
      {!isCompact && !needsIndex && isGroupingShown && (
        <Button
          text={store.isGrouping ? "Pause Grouping" : "Resume Grouping"}
          icon={store.isGrouping ? "Pause" : "PlayArrow"}
          onClick={handleGroupingToggle}
          width="12rem"
        />
      )}

      {!needsIndex && store.unindexedCount > 0 && (
        <Button
          icon="Build"
          tooltip="Update search index"
          pill={Fmt.commas(store.unindexedCount)}
          onClick={handleBuildIndex}
          disabled={isRepairRunning || store.isScanning}
        />
      )}

      {needsIndex ? (
        <Button
          text={isCompact ? undefined : buildLabel}
          tooltip={isCompact ? buildLabel : undefined}
          icon="Build"
          color={isCompact ? undefined : colors.custom.blue}
          onClick={handleBuildIndex}
          disabled={isRepairRunning}
          width={isCompact ? undefined : "10rem"}
        />
      ) : store.isScanning ? (
        <Button
          text={isCompact ? undefined : pauseLabel}
          tooltip={isCompact ? pauseLabel : undefined}
          icon="Pause"
          onClick={store.pause}
          disabled={store.cancelRequested}
          width={isCompact ? undefined : "10rem"}
        />
      ) : (
        <Button
          text={isCompact ? undefined : scanLabel}
          tooltip={isCompact ? scanLabel : undefined}
          icon={isResumable ? "PlayArrow" : "Search"}
          color={isCompact ? undefined : colors.custom.blue}
          onClick={store.scan}
          disabled={
            store.isApplyingOptions || store.isArchiving || store.isPageLoading || store.isStarting
          }
          width={isCompact ? undefined : "10rem"}
        />
      )}
    </>
  );
});
