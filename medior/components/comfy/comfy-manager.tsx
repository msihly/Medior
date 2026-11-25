import { useEffect, useRef, useState } from "react";
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Comp,
  Input,
  Modal,
  SEARCH_HEADER_PROPS,
  Text,
  TooltipWrapper,
  UniformList,
  View,
} from "medior/components";
import { ComfyTab, useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { MomoKindId } from "medior/utils/common";
import { ComfyJobEditor } from "./comfy-job-editor";
import { ComfyJobLibrary } from "./comfy-job-library";
import { ComfyConfirmationModal, ComfyCopiesModal, ComfySplitModal } from "./comfy-modals";
import { ComfyOverview } from "./comfy-overview";
import { ComfyQueueView } from "./comfy-queue-view";
import { COMFY_PHASE_LABELS, parseFrameList, toSentence } from "./utils";

const PREVIEW_FRAMES_NOTE =
  "Frames to preview, like 0, 120, 240, each snapped to the start of its 17-frame chunk.";

const PREVIEWS_NOTE =
  "Shows each sampling step's chosen frames on the job's card, using taeh3.safetensors in models/vae_approx.";

const TABS: { label: string; value: ComfyTab }[] = [
  { label: "All Jobs", value: "all" },
  { label: "Encode", value: "encode" },
  { label: "Sample", value: "sample" },
  { label: "Finalize", value: "finalize" },
  { label: "Queue & Timings", value: "queue" },
];

/** The Manager in Medior: momo-minimax's jobs, queue, and safety controls, run on ComfyUI without its web UI. */
export const ComfyManager = Comp(() => {
  const stores = useStores();
  const store = stores.comfy;

  const [framesDraft, setFramesDraft] = useState<string>(null);

  const sendingFrames = useRef<string>(null);

  const importJob = stores.home.getJob("importComfyFiles");
  const safety = store.safety;
  const lastFailure = store.queueSummary?.last_failure;

  useEffect(() => {
    loadState();
  }, []);

  const loadState = async () => {
    const res = await store.loadState();
    if (!res.success) toast.error(res.error);
  };

  const handleAcknowledge = async () => {
    const res = await store.acknowledgeStop();
    if (!res.success) toast.error(res.error);
  };

  const handleImportAll = async () => {
    const res = await store.importAll();
    if (!res.success) toast.error(res.error);
  };

  const handleKind = async (kind: MomoKindId) => {
    const res = await store.showKind(kind);
    if (!res.success) toast.error(res.error);
  };

  const handleNewJob = async () => {
    const res = await store.createJob();
    if (!res.success) toast.error(res.error);
  };

  /** Typed frames apply when Enter is pressed or the field is left, once while they're being sent; text that isn't a list of frame numbers stays to be corrected. */
  const handleFrames = async () => {
    if (framesDraft === null || framesDraft === sendingFrames.current) return;

    const frames = parseFrameList(framesDraft);

    if (!frames) toast.error("Enter frame numbers, like 0, 120, 240.");
    else {
      sendingFrames.current = framesDraft;

      const res = await store.setSamplePreviews({ frames });
      if (!res.success) toast.error(res.error);
      else setFramesDraft(null);

      sendingFrames.current = null;
    }
  };

  const handlePreviews = async (isEnabled: boolean) => {
    const res = await store.setSamplePreviews({ isEnabled });
    if (!res.success) toast.error(res.error);
  };

  const handleShowFailedJob = async () => {
    const res = await store.showJob(lastFailure.job_id);
    if (!res.success) toast.error(res.error);
  };

  const handleStop = async () => {
    if (store.withConfirmations) store.setConfirmation({ kind: "stop" });
    else {
      const res = await store.stop();
      if (!res.success) toast.error(res.error);
    }
  };

  const handleTab = async (tab: ComfyTab) => {
    store.setTab(tab);

    const res =
      tab === "queue" ? await store.queue.loadPage() : await store.library.loadPage({ offset: 0 });
    if (!res.success) toast.error(res.error);
  };

  return (
    <View column flex={1} minHeight={0} overflow="hidden">
      <Modal.Content dividers={false} overflow="hidden" padding={{ all: 0 }}>
        <Card
          flex={1}
          height="100%"
          overflow="hidden"
          padding={{ all: 0 }}
          bgColor={colors.background}
          headerProps={SEARCH_HEADER_PROPS}
          header={
            <View column flex={1}>
              {store.kinds.length > 1 && (
                <View row justify="center" spacing="0.5rem" padding={{ top: "0.4rem" }}>
                  {store.kinds.map((kind) => {
                    const isActive = kind.id === store.kind;

                    return (
                      <Button
                        key={kind.id}
                        text={kind.label}
                        onClick={() => handleKind(kind.id)}
                        color={isActive ? colors.control : "transparent"}
                        colorOnHover={colors.control}
                        textColor={isActive ? colors.custom.white : colors.custom.lightGrey}
                      />
                    );
                  })}
                </View>
              )}

              <UniformList row flex={1} justify="space-between">
                <View row align="center" spacing="0.5rem">
                  <TooltipWrapper
                    tooltip={store.connectionReason || stores.home.settings.comfy.url}
                  >
                    <Chip
                      label={
                        store.status.isConnected
                          ? "Connected"
                          : store.status.isRetrying
                            ? "Connecting…"
                            : "Disconnected"
                      }
                      bgColor={
                        store.status.isConnected
                          ? colors.custom.green
                          : store.status.isRetrying
                            ? colors.custom.orange
                            : colors.custom.red
                      }
                      width="7.5rem"
                    />
                  </TooltipWrapper>

                  {store.dispatch?.active && (
                    <Button
                      text="Stop Queue"
                      icon="Stop"
                      onClick={handleStop}
                      disabled={!store.status.isConnected}
                      color={colors.custom.red}
                    />
                  )}

                  {safety?.blocked && (
                    <Button
                      text="Acknowledge / Unlock Queue"
                      icon="LockOpen"
                      tooltip={store.acknowledgeBlockReason || undefined}
                      onClick={handleAcknowledge}
                      disabled={!!store.acknowledgeBlockReason}
                    />
                  )}
                </View>

                <View row justify="center" align="center" spacing="0.5rem">
                  {TABS.map((tab) => {
                    const isActive = tab.value === store.tab;

                    return (
                      <Button
                        key={tab.value}
                        text={tab.label}
                        onClick={() => handleTab(tab.value)}
                        color={isActive ? colors.control : "transparent"}
                        colorOnHover={colors.control}
                        textColor={isActive ? colors.custom.white : colors.custom.lightGrey}
                      />
                    );
                  })}
                </View>

                <View row justify="flex-end" align="center" spacing="0.5rem">
                  <TooltipWrapper tooltip={PREVIEWS_NOTE}>
                    <View row flex="none">
                      <Checkbox
                        label="Previews"
                        checked={!!store.dispatch?.sample_previews}
                        setChecked={handlePreviews}
                        disabled={!store.dispatch}
                        flex="none"
                        width="auto"
                      />
                    </View>
                  </TooltipWrapper>

                  <TooltipWrapper tooltip={PREVIEW_FRAMES_NOTE}>
                    <View row align="center" spacing="0.3rem" flex="none">
                      <Text>{"Frames"}</Text>

                      <Input
                        value={framesDraft ?? (store.dispatch?.preview_frames ?? [0]).join(", ")}
                        setValue={setFramesDraft}
                        onEnter={handleFrames}
                        onBlur={handleFrames}
                        disabled={!store.dispatch}
                        width="7rem"
                        dense
                      />
                    </View>
                  </TooltipWrapper>

                  <Button
                    text="Import All"
                    icon="Download"
                    tooltip="Imports every job's files that aren't in Medior"
                    onClick={handleImportAll}
                    loading={!!importJob}
                    disabled={!store.status.isConnected || !!importJob}
                  />

                  <Button
                    text="New Job"
                    icon="Add"
                    tooltip={`From the ${store.getKindLabel(store.kind).toLowerCase()} workflow in Settings`}
                    onClick={handleNewJob}
                    loading={store.isCreatingJob}
                    disabled={!store.status.isConnected || store.isCreatingJob}
                    color={colors.custom.blue}
                  />

                  <Button text="Refresh" icon="Refresh" onClick={loadState} />
                </View>
              </UniformList>
            </View>
          }
        >
          {!store.status.isConnected && (
            <View row align="center" spacing="0.5rem" padding={{ all: "0.4rem 0.5rem" }}>
              <Text
                color={store.status.isRetrying ? colors.custom.orange : colors.custom.red}
                whiteSpace="normal"
                flex={1}
              >
                {store.connectionReason}
              </Text>

              <Button text="Connect Now" icon="Power" onClick={loadState} />
            </View>
          )}

          {safety?.blocked && (
            <View row align="center" spacing="0.5rem" padding={{ all: "0.4rem 0.5rem" }}>
              <Text color={colors.custom.red} whiteSpace="normal" flex={1}>
                {`${toSentence(safety.reason)} ${safety.restart_required ? "Restart ComfyUI before unlocking." : "Stopped jobs stay stopped after unlocking."}`}
              </Text>

              {lastFailure && (
                <Button
                  text="Show Failed Job"
                  icon="Visibility"
                  tooltip={`${lastFailure.name} · ${COMFY_PHASE_LABELS[lastFailure.phase]}`}
                  onClick={handleShowFailedJob}
                />
              )}
            </View>
          )}

          {safety?.cleanup_pending && (
            <Text
              color={colors.custom.orange}
              padding={{ all: "0.4rem 0.5rem 0" }}
              whiteSpace="normal"
            >
              {"Waiting for ComfyUI to release resources."}
            </Text>
          )}

          {store.status.isConnected && <ComfyOverview />}

          {store.tab === "queue" ? <ComfyQueueView /> : <ComfyJobLibrary />}
        </Card>
      </Modal.Content>

      {store.editor.isOpen && <ComfyJobEditor />}

      {store.copyJobId && <ComfyCopiesModal />}

      {store.splitJobId && <ComfySplitModal />}

      <ComfyConfirmationModal />
    </View>
  );
});
