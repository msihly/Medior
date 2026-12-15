import {
  Button,
  Card,
  CenteredText,
  Comp,
  Icon,
  LoadingOverlay,
  Pagination,
  TabButton,
  Text,
  TooltipWrapper,
  View,
} from "medior/components";
import { COMFY_QUEUE_PAGE_SIZE, useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { QueueRow } from "./comfy-queue-view/queue-row";

const FILTERS: { label: string; value: "all" | "problems" }[] = [
  { label: "All Attempts", value: "all" },
  { label: "Failed & Cancelled", value: "problems" },
];

const SCOPES: { label: string; value: "current" | "history" }[] = [
  { label: "Current Batch", value: "current" },
  { label: "Run History", value: "history" },
];

const SCOPE_NOTES: Record<"current" | "history", string> = {
  current: "Every planned phase, run one at a time.",
  history: "Past phase runs, newest first.",
};

export const ComfyQueueView = Comp(() => {
  const stores = useStores();
  const store = stores.comfy;
  const queue = store.queue;

  const isHistory = queue.scope === "history";
  const current = isHistory ? null : store.queueSummary?.current;
  const page = Math.floor(queue.offset / COMFY_QUEUE_PAGE_SIZE) + 1;
  const pageCount = Math.max(1, Math.ceil(queue.total / COMFY_QUEUE_PAGE_SIZE));

  const loadPage = async (offset: number) => {
    const res = await queue.loadPage({ offset });
    if (!res.success) toast.error(res.error);
  };

  const handleFilter = (filter: "all" | "problems") => {
    queue.setFilter(filter);
    loadPage(0);
  };

  const handleJump = () =>
    loadPage(Math.floor((current.position - 1) / COMFY_QUEUE_PAGE_SIZE) * COMFY_QUEUE_PAGE_SIZE);

  const handlePageChange = (page: number) => loadPage((page - 1) * COMFY_QUEUE_PAGE_SIZE);

  const handleScope = (scope: "current" | "history") => {
    queue.setScope(scope);
    loadPage(0);
  };

  return (
    <Card
      flex={1}
      minHeight={0}
      overflow="hidden"
      padding={{ all: 0 }}
      headerProps={{ justify: "space-between", padding: { all: "0.3rem 0.5rem" } }}
      header={
        <View row flex={1} align="center" justify="space-between" spacing="0.5rem">
          <View row align="center" spacing="0.3rem">
            <Text preset="title">{isHistory ? "Run History" : "Current Batch"}</Text>

            <TooltipWrapper tooltip={SCOPE_NOTES[queue.scope]}>
              <Icon name="InfoOutline" color={colors.custom.lightGrey} size="1.1em" />
            </TooltipWrapper>
          </View>

          <View row align="center" spacing="0.5rem">
            {isHistory
              ? FILTERS.map(({ label, value }) => (
                  <TabButton
                    key={value}
                    text={label}
                    onClick={() => handleFilter(value)}
                    isActive={queue.filter === value}
                  />
                ))
              : current && <Button text="Jump To Running" icon="MyLocation" onClick={handleJump} />}

            {SCOPES.map(({ label, value }) => (
              <TabButton
                key={value}
                text={label}
                onClick={() => handleScope(value)}
                isActive={queue.scope === value}
              />
            ))}
          </View>
        </View>
      }
    >
      <View column flex={1} minHeight={0} position="relative" overflow="hidden auto">
        <LoadingOverlay isLoading={queue.isLoading} />

        {queue.rows.length ? (
          queue.rows.map((row, index) => <QueueRow key={row.prompt_id} index={index} row={row} />)
        ) : queue.loadError ? (
          <View column flex={1} align="center" justify="center" spacing="0.5rem">
            <Text color={colors.custom.red} whiteSpace="normal" textAlign="center">
              {`The queue couldn't be loaded: ${queue.loadError}`}
            </Text>

            <Button text="Retry" icon="Refresh" onClick={() => loadPage(queue.offset)} />
          </View>
        ) : (
          <CenteredText text="No recorded phases in this view." color={colors.custom.lightGrey} />
        )}
      </View>

      <Pagination inline count={pageCount} page={page} onChange={handlePageChange} />
    </Card>
  );
});
