import {
  Chip,
  Comp,
  DashboardCard,
  IconButton,
  SortableListMove,
  TaskQueue,
  TaskQueueTask,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, CssColor, toast } from "medior/utils/client";
import { DashboardTaskDef } from "medior/utils/common";
import { CardControls, DashboardCardContentProps } from "./card-parts";
import { useCardActions } from "./hooks";
import { OPERATION_LABELS } from "./task-editor-modal";

const STATUS_CHIPS: Record<DashboardTaskDef["status"], { color?: CssColor; label: string }> = {
  done: { color: colors.custom.green, label: "Done" },
  error: { color: colors.custom.red, label: "Failed" },
  queued: { label: "Queued" },
  running: { color: colors.custom.blue, label: "Running" },
};

export const TaskQueueCard = Comp(({ card }: DashboardCardContentProps) => {
  const stores = useStores();
  const store = stores.dashboard;

  const { handleConfigure } = useCardActions(card);

  const handleAddTask = () => store.openTaskDraft({ id: "", status: "queued", title: "" });

  const handleMove = async (move: SortableListMove) => {
    const res = await store.moveTask(move);
    if (!res.success) toast.error(res.error);
  };

  const handleRunToggle = async () => {
    if (store.isQueueRunning) store.setIsQueueRunning(false);
    else {
      const res = await store.runQueue();
      if (!res.success) toast.error(res.error);
    }
  };

  const tasks: TaskQueueTask[] = store.tasks.map((task) => {
    const statusChip = STATUS_CHIPS[task.status];

    const handleRemoveTask = async () => {
      const res = await store.removeTask(task.id);
      if (!res.success) toast.error(res.error);
    };

    const handleRequeue = async () => {
      const res = await store.requeueTask(task.id);
      if (!res.success) toast.error(res.error);
    };

    return {
      controls: (
        <>
          {(task.status === "done" || task.status === "error") && (
            <IconButton name="Replay" tooltip="Queue Again" onClick={handleRequeue} />
          )}

          <IconButton
            name="Close"
            tooltip="Remove"
            onClick={handleRemoveTask}
            disabled={task.status === "running"}
          />
        </>
      ),
      error: task.error,
      icon: "Build",
      iconColor: colors.custom.lightGrey,
      id: task.id,
      status: (
        <>
          <Chip label={OPERATION_LABELS[task.operation]} width="10rem" />

          <Chip label={statusChip.label} bgColor={statusChip.color} width="5rem" />
        </>
      ),
      title: task.title,
    };
  });

  return (
    <DashboardCard
      title={card.title}
      padding={{ all: 0 }}
      headerRightNode={
        <CardControls onConfigure={handleConfigure}>
          <IconButton name="Add" tooltip="Add Task" onClick={handleAddTask} />

          <IconButton
            name={store.isQueueRunning ? "Pause" : "PlayArrow"}
            tooltip={store.isQueueRunning ? "Pause the queue after this task" : "Run the queue"}
            onClick={handleRunToggle}
          />
        </CardControls>
      }
    >
      <TaskQueue tasks={tasks} onMove={handleMove} />
    </DashboardCard>
  );
});
