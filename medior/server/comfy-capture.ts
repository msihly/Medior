import { BrowserWindow, session } from "electron";
import fs from "fs/promises";
import { createHash } from "crypto";
import { MomoWorkflowKindId, sleep } from "medior/utils/common";
import { getConfig } from "medior/utils/server";
import { getComfyUrl } from "medior/utils/server/comfy";

export interface ComfyWorkflowCapture {
  output: object;
  workflow: object;
}

const PARTITION = "comfyui-capture";

const READY_POLL_MS = 250;
const READY_TIMEOUT_MS = 60000;

const captures = new Map<
  MomoWorkflowKindId,
  { key: string; pending: Promise<ComfyWorkflowCapture> }
>();

const isComfyRequest = (requestUrl: string, comfyOrigin: string) => {
  const url = new URL(requestUrl);

  if (url.protocol === "data:" || url.protocol === "blob:") return true;
  else if (url.protocol === "ws:" || url.protocol === "wss:")
    url.protocol = url.protocol === "wss:" ? "https:" : "http:";

  return url.origin === comfyOrigin;
};

const waitForApp = async (window: BrowserWindow) => {
  const startedAt = Date.now();

  while (
    !(await window.webContents.executeJavaScript(
      "Boolean(window.app?.rootGraph && typeof window.app.graphToPrompt === 'function')",
    ))
  ) {
    if (Date.now() - startedAt > READY_TIMEOUT_MS)
      throw new Error("ComfyUI's frontend did not finish loading.");

    await sleep(READY_POLL_MS);
  }
};

const capture = async (comfyUrl: string, workflowText: string) => {
  const comfyOrigin = new URL(comfyUrl).origin;
  const captureSession = session.fromPartition(PARTITION);

  captureSession.webRequest.onBeforeRequest((details, callback) =>
    callback({ cancel: !isComfyRequest(details.url, comfyOrigin) }),
  );

  const window = new BrowserWindow({
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, partition: PARTITION },
  });

  try {
    await window.loadURL(comfyUrl);
    await waitForApp(window);

    return (await window.webContents.executeJavaScript(`(async () => {
      const { app } = window;
      await app.loadGraphData(JSON.parse(${JSON.stringify(workflowText)}), true, false);

      while (app.configuringGraph) await new Promise((resolve) => setTimeout(resolve, 50));

      const data = await app.graphToPrompt();
      if (!data?.output || !data?.workflow) throw new Error("ComfyUI did not return a prompt for the workflow.");

      return { output: data.output, workflow: data.workflow };
    })()`)) as ComfyWorkflowCapture;
  } finally {
    window.destroy();
  }
};

const getComfySession = async (comfyUrl: string) => {
  let res: Response;

  try {
    res = await fetch(`${comfyUrl}/h3-library/safety`);
  } catch (error) {
    throw new Error(`ComfyUI can't be reached at ${comfyUrl}: ${error.message}`);
  }

  if (!res.ok) throw new Error(`ComfyUI answered its safety status with HTTP ${res.status}.`);

  return ((await res.json()) as { session: string }).session;
};

export const captureComfyWorkflow = async (kind: MomoWorkflowKindId) => {
  const comfyUrl = getComfyUrl();
  const filePath = (getConfig().comfy.workflowPaths[kind] ?? "").trim().replace(/^"(.*)"$/, "$1");

  if (!filePath) throw new Error(`Choose the ${kind} workflow file in Settings first.`);

  const comfySession = await getComfySession(comfyUrl);
  const workflowText = await fs.readFile(filePath, "utf8");
  const key = createHash("sha256")
    .update(`${comfyUrl}\n${comfySession}\n${workflowText}`)
    .digest("hex");

  if (captures.get(kind)?.key !== key) {
    const pending = capture(comfyUrl, workflowText);

    captures.set(kind, { key, pending });

    pending.catch(() => {
      if (captures.get(kind)?.pending === pending) captures.delete(kind);
    });
  }

  return await captures.get(kind).pending;
};
