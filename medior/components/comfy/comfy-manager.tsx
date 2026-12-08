import { useEffect, useRef, useState } from "react";
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Comp,
  Divider,
  Input,
  Modal,
  SEARCH_HEADER_PROPS,
  TabButton,
  Text,
  TooltipWrapper,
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
import { parseFrameList } from "./utils";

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

  const rejectedFrames = useRef<string>(null);
  const sendingFrames = useRef<string>(null);

  const importJob = stores.home.getJob("importComfyFiles");

  useEffect(() => {
    loadState();
  }, []);

  const loadState = async () => {
    const res = await store.loadState();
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

  /** Typed frames apply when Enter is pressed or the field is left, once while they're being sent; text that isn't a list of frame numbers is reported once and stays to be corrected. */
  const handleFrames = async () => {
    if ([null, rejectedFrames.current, sendingFrames.current].includes(framesDraft)) return;

    const frames = parseFrameList(framesDraft);

    if (!frames) {
      rejectedFrames.current = framesDraft;
      toast.error("Enter frame numbers, like 0, 120, 240.");
    } else {
      sendingFrames.current = framesDraft;

      const res = await store.setSamplePreviews({ frames });
      if (!res.success) toast.error(res.error);
      else setFramesDraft(null);

      sendingFrames.current = null;
    }
  };

  /** An edit lets the next rejection be reported again. */
  const handleFramesDraft = (text: string) => {
    rejectedFrames.current = null;
    setFramesDraft(text);
  };

  const handleFreeMemory = async () => {
    const res = await store.freeMemory({ withCache: true });
    if (!res.success) toast.error(res.error);
  };

  const handlePreviews = async (isEnabled: boolean) => {
    const res = await store.setSamplePreviews({ isEnabled });
    if (!res.success) toast.error(res.error);
  };

  const handleRestartComfy = async () => {
    if (store.dispatch?.active && store.withConfirmations)
      store.setConfirmation({ kind: "restartComfy" });
    else {
      const res = await store.restartComfy();
      if (!res.success) toast.error(res.error);
      else toast.success("Ran ComfyUI's start script.");
    }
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

  const handleUnloadModels = async () => {
    const res = await store.freeMemory({ withCache: false });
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
              <View row justify="center" spacing="0.5rem" padding={{ top: "0.4rem" }}>
                {store.kinds.length > 1 && (
                  <>
                    {store.kinds.map((kind) => (
                      <TabButton
                        key={kind.id}
                        text={kind.label}
                        onClick={() => handleKind(kind.id)}
                        isActive={kind.id === store.kind}
                      />
                    ))}

                    <Divider orientation="vertical" />
                  </>
                )}

                {TABS.map((tab) => (
                  <TabButton
                    key={tab.value}
                    text={tab.label}
                    onClick={() => handleTab(tab.value)}
                    isActive={tab.value === store.tab}
                  />
                ))}
              </View>

              <View row flex={1} align="center" justify="space-between" spacing="0.5rem">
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

                  <Button
                    text="Unload Models"
                    icon="Eject"
                    tooltip="Unloads ComfyUI's models once its running prompt ends"
                    onClick={handleUnloadModels}
                    disabled={!store.status.isConnected}
                  />

                  <Button
                    text="Free Memory"
                    icon="CleaningServices"
                    tooltip="Also clears ComfyUI's cache, so every model loads again"
                    onClick={handleFreeMemory}
                    disabled={!store.status.isConnected}
                  />

                  <Button
                    text={store.status.isConnected ? "Restart ComfyUI" : "Start ComfyUI"}
                    icon={store.status.isConnected ? "RestartAlt" : "PlayArrow"}
                    tooltip={
                      stores.home.settings.comfy.startScript
                        ? "Runs the start script from Settings, stopping ComfyUI first"
                        : "Choose ComfyUI's start script in Settings first"
                    }
                    onClick={handleRestartComfy}
                    loading={store.isRestartingComfy}
                    disabled={!stores.home.settings.comfy.startScript || store.isRestartingComfy}
                  />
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
                        setValue={handleFramesDraft}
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
              </View>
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

          {store.safety?.cleanup_pending && (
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
