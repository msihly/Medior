import { useEffect, useRef, useState } from "react";
import {
  Button,
  CardGrid,
  Chip,
  Comp,
  Dropdown,
  Input,
  LoadingOverlay,
  Pagination,
  TabButton,
  Text,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { Fmt, getCountLabel, MomoJobFilter, MomoJobSort } from "medior/utils/common";
import { ComfyJobCard } from "./comfy-job-card";
import { COMFY_PHASE_LABELS, openLinkedFile, showRunResult, showSelectionResult } from "./utils";

const FILTERS: { label: string; value: MomoJobFilter }[] = [
  { label: "All", value: "all" },
  { label: "Unfinished", value: "unfinished" },
  { label: "Failed", value: "failed" },
  { label: "Finalized", value: "finalized" },
  { label: "Selected", value: "selected" },
  { label: "Archived", value: "archived" },
];

/** Searches run once typing pauses this long. */
const SEARCH_DELAY_MS = 300;

const SORT_OPTIONS: { label: string; value: MomoJobSort }[] = [
  { label: "Newest First", value: "created" },
  { label: "Recently Updated", value: "updated" },
  { label: "Name", value: "name" },
];

/** The shown tab's jobs, with the Manager's selection, archive, delete, gallery, and run controls, search, filter, and sort. */
export const ComfyJobLibrary = Comp(() => {
  const stores = useStores();
  const store = stores.comfy;
  const library = store.library;

  const [isGalleryLoading, setIsGalleryLoading] = useState(false);
  const [isQueuing, setIsQueuing] = useState(false);
  const [search, setSearch] = useState(library.search);

  const cardsRef = useRef<HTMLDivElement>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout>>(null);

  const phase = library.tab === "all" ? null : library.tab;
  const selectedCount = library.selectedIds.length;
  const summary = store.queueSummary;
  const isArchivedShown = library.filter === "archived";
  const isFiltered = !!library.search.trim() || library.filter !== "all";
  const isUnfinishedShown =
    summary?.total > 0 &&
    !summary.remaining &&
    summary.completed < summary.total &&
    !store.dispatch?.active;
  const page = Math.floor(library.offset / library.pageSize) + 1;
  const pageCount = Math.max(1, Math.ceil(library.total / library.pageSize));
  const runReason = store.blockReason || (isQueuing ? "Queuing…" : "");
  const selectReason = !runReason && !selectedCount ? "Select jobs to run first." : "";

  // A search set elsewhere, such as by Find Copies, shows in the search field.
  useEffect(() => {
    setSearch(library.search);
  }, [library.search]);

  useEffect(() => () => clearTimeout(searchTimer.current), []);

  useEffect(() => {
    cardsRef.current?.scrollTo({ behavior: "instant", top: 0 });
  }, [library.offset, library.tab]);

  const loadPage = async (offset = library.offset) => {
    const res = await library.loadPage({ offset });
    if (!res.success) toast.error(res.error);
  };

  /** Under the Archived filter, the selected jobs are unarchived without asking, as Unarchive does. */
  const handleArchiveSelected = async () => {
    if (store.withConfirmations && !isArchivedShown)
      store.setConfirmation({ jobIds: [...library.selectedIds], kind: "archiveSelected" });
    else {
      const res = await store.archiveJobs({
        isArchived: !isArchivedShown,
        jobIds: [...library.selectedIds],
      });

      if (!res.success) toast.error(res.error);
      else
        showSelectionResult({
          action: isArchivedShown ? "Unarchived" : "Archived",
          errors: res.data.errors,
          jobIds: res.data.changedIds,
          segments: res.data.segments,
          warnings: res.data.warnings,
        });
    }
  };

  const handleClearFilters = () => {
    clearTimeout(searchTimer.current);
    setSearch("");
    library.setSearch("");
    library.setFilter("all");
    loadPage(0);
  };

  // Deleting always asks, as Delete does.
  const handleDeleteSelected = () =>
    store.setConfirmation({ jobIds: [...library.selectedIds], kind: "deleteSelected" });

  const handleFilter = (filter: MomoJobFilter) => {
    library.setFilter(filter);
    loadPage(0);
  };

  const handleGallery = async () => {
    setIsGalleryLoading(true);
    const res = await store.getGalleryFiles();
    setIsGalleryLoading(false);

    if (!res.success) toast.error(res.error);
    else if (!res.data.length) toast.info("None of these jobs' outputs are in Medior to show.");
    else
      openLinkedFile(
        res.data[0],
        res.data.map(({ id }) => id),
      );
  };

  const handlePageChange = (page: number) => loadPage((page - 1) * library.pageSize);

  const handleQueuePhase = async () => {
    setIsQueuing(true);
    const res = await store.queuePhase({ jobIds: [...library.selectedIds], phase });
    setIsQueuing(false);

    if (!res.success) toast.error(res.error);
    else
      toast.success(
        `Queued ${getCountLabel(selectedCount, `${COMFY_PHASE_LABELS[phase]} phase`)}.`,
      );
  };

  const handleRunAll = async () => {
    if (store.withConfirmations) {
      const res = await store.getPendingSummary();
      if (!res.success) toast.error(res.error);
      else if (!res.data.job_count) toast.info("No unfinished jobs.");
      else if (res.data.limit && res.data.job_count > res.data.limit)
        toast.error(
          `${getCountLabel(res.data.job_count, "unfinished job")} exceed the ${res.data.limit}-job batch limit, so select a batch instead.`,
        );
      else store.setConfirmation({ kind: "runAll", summary: res.data });
    } else await runJobs({ isAllPending: true });
  };

  const handleRunSelected = () => runJobs({ jobIds: [...library.selectedIds] });

  const handleSearch = (value: string) => {
    setSearch(value);
    clearTimeout(searchTimer.current);

    searchTimer.current = setTimeout(() => {
      library.setSearch(value);
      loadPage(0);
    }, SEARCH_DELAY_MS);
  };

  const handleSelectUnfinished = async () => {
    const res = await store.selectUnfinished();
    if (!res.success) toast.error(res.error);
    else if (!res.data)
      toast.info(
        `Every ${store.getKindLabel(store.kind).toLowerCase()} job in the last batch is finished.`,
      );
    else toast.info(`Selected ${getCountLabel(res.data, "unfinished job")}.`);
  };

  const handleSort = (sort: MomoJobSort) => {
    library.setSort(sort);
    loadPage(0);
  };

  const runJobs = async (args: { isAllPending?: boolean; jobIds?: string[] }) => {
    setIsQueuing(true);
    const res = await store.runJobs(args);
    setIsQueuing(false);

    showRunResult(res);
  };

  return (
    <View column flex={1} minHeight={0} overflow="hidden">
      <View row align="center" wrap="wrap" spacing="0.5rem" padding={{ all: "0.4rem 0.5rem" }}>
        <Button
          text={library.isPageSelected ? "Deselect Page" : "Select Page"}
          icon={library.isPageSelected ? "Deselect" : "SelectAll"}
          tooltip={
            !library.selectableJobs.length && !library.isLoading
              ? "Nothing on this page can be selected."
              : undefined
          }
          onClick={library.togglePage}
          disabled={!library.selectableJobs.length || library.isLoading}
        />

        <Button
          text="Clear Selection"
          icon="ClearAll"
          onClick={library.clearSelection}
          disabled={!selectedCount}
        />

        <Button
          text={isArchivedShown ? "Unarchive Selected" : "Archive Selected"}
          icon={isArchivedShown ? "Unarchive" : "Archive"}
          pill={selectedCount || undefined}
          tooltip={
            selectedCount
              ? undefined
              : `Select jobs to ${isArchivedShown ? "unarchive" : "archive"} first.`
          }
          onClick={handleArchiveSelected}
          disabled={!selectedCount}
        />

        <Button
          text="Delete Selected"
          icon="Delete"
          pill={selectedCount || undefined}
          tooltip={selectedCount ? undefined : "Select jobs to delete first."}
          onClick={handleDeleteSelected}
          disabled={!selectedCount}
        />

        <Button
          text="Gallery"
          icon="ViewCarousel"
          tooltip={
            selectedCount
              ? "Opens the selected jobs' outputs in a carousel."
              : "Opens the listed jobs' outputs in a carousel."
          }
          onClick={handleGallery}
          loading={isGalleryLoading}
          disabled={isGalleryLoading || !store.status.isConnected}
        />

        {isUnfinishedShown && (
          <Button
            text="Select Unfinished From Last Batch"
            icon="PlaylistAddCheck"
            onClick={handleSelectUnfinished}
          />
        )}

        {selectedCount > 0 && (
          <Chip label={`${Fmt.commas(selectedCount)} Selected`} width="8.5rem" />
        )}

        <View row flex={1} align="center" justify="flex-end" spacing="0.5rem">
          {runReason && store.status.isConnected && (
            <Text color={colors.custom.orange} whiteSpace="normal" textAlign="right" minWidth={0}>
              {runReason}
            </Text>
          )}

          {phase && (
            <Button
              text={`Queue ${COMFY_PHASE_LABELS[phase]}`}
              icon="Queue"
              pill={selectedCount || undefined}
              tooltip={runReason || selectReason || undefined}
              onClick={handleQueuePhase}
              disabled={!!runReason || !selectedCount}
            />
          )}

          <Button
            text="Run Selected To Completion"
            icon="PlaylistPlay"
            pill={selectedCount || undefined}
            tooltip={runReason || selectReason || "Skips completed phases."}
            onClick={handleRunSelected}
            disabled={!!runReason || !selectedCount}
          />

          <Button
            text="Run All Pending"
            icon="PlayArrow"
            pill={store.pendingCount ?? undefined}
            tooltip={runReason || "Skips completed phases."}
            onClick={handleRunAll}
            disabled={!!runReason}
            color={colors.custom.blue}
          />
        </View>
      </View>

      <View row align="center" wrap="wrap" spacing="0.5rem" padding={{ all: "0 0.5rem 0.4rem" }}>
        <Input
          value={search}
          setValue={handleSearch}
          placeholder="Search names, prompts, models, LoRAs, and inputs"
          dense
          flex={1}
          minWidth="18rem"
        />

        <Text preset="detail-label">{"Show"}</Text>

        <View row align="center" spacing="0.2rem">
          {FILTERS.map(({ label, value }) => (
            <TabButton
              key={value}
              text={label}
              onClick={() => handleFilter(value)}
              isActive={library.filter === value}
            />
          ))}
        </View>

        <Text preset="detail-label">{"Sort"}</Text>

        <Dropdown
          options={SORT_OPTIONS}
          value={library.sort}
          setValue={handleSort}
          dense
          width="11rem"
        />

        {isFiltered && (
          <Button text="Clear Search & Filter" icon="Clear" onClick={handleClearFilters} />
        )}
      </View>

      <View column flex={1} minHeight={0} position="relative" overflow="hidden">
        <LoadingOverlay isLoading={library.isLoading} />

        {library.jobs.length ? (
          <CardGrid
            ref={cardsRef}
            cards={library.jobs.map((job) => (
              <ComfyJobCard key={job.id} job={job} />
            ))}
            maxCards={4}
            height="100%"
          />
        ) : (
          <View column flex={1} align="center" justify="center" spacing="0.5rem">
            <Text
              color={
                store.status.isConnected && library.loadError
                  ? colors.custom.red
                  : colors.custom.lightGrey
              }
              whiteSpace="normal"
              textAlign="center"
            >
              {!store.status.isConnected
                ? "The jobs show once ComfyUI is connected."
                : library.loadError
                  ? `The jobs couldn't be loaded: ${library.loadError}`
                  : isFiltered
                    ? "No jobs match the search and filter."
                    : !phase
                      ? `No stored ${store.getKindLabel(store.kind).toLowerCase()} jobs.`
                      : `No jobs are waiting for ${COMFY_PHASE_LABELS[phase]}.`}
            </Text>

            {!store.status.isConnected ? null : library.loadError ? (
              <Button text="Retry" icon="Refresh" onClick={() => loadPage()} />
            ) : isFiltered ? (
              <Button text="Clear Search & Filter" icon="Clear" onClick={handleClearFilters} />
            ) : null}
          </View>
        )}
      </View>

      <Pagination inline count={pageCount} page={page} onChange={handlePageChange} />
    </View>
  );
});
