import { BrowserWindow, session } from "electron";
import fs from "fs/promises";
import { createHash } from "crypto";
import { MomoKindId, sleep } from "medior/utils/common";
import { getConfig } from "medior/utils/server";

/** A workflow as the ComfyUI frontend's graphToPrompt returns it: the prompt ComfyUI runs, and the workflow it was made from. */
export interface ComfyWorkflowCapture {
  output: object;
  workflow: object;
}

/** In memory only, so nothing the frontend stores outlives Medior's session. */
const PARTITION = "comfyui-capture";

const READY_POLL_MS = 250;
const READY_TIMEOUT_MS = 60000;

/** Each kind's latest capture, under the hash of the ComfyUI run and workflow contents it was made from, kept for Medior's session. */
const captures = new Map<MomoKindId, { key: string; pending: Promise<ComfyWorkflowCapture> }>();

/** Requests to anything but ComfyUI are cancelled, so the frontend reaches no other host; data and blob URLs never leave the window. */
const isComfyRequest = (requestUrl: string, comfyOrigin: string) => {
  const url = new URL(requestUrl);

  if (url.protocol === "data:" || url.protocol === "blob:") return true;
  else if (url.protocol === "ws:" || url.protocol === "wss:")
    url.protocol = url.protocol === "wss:" ? "https:" : "http:";

  return url.origin === comfyOrigin;
};

/** Waits for the frontend's app to load its graph, which it sets on window once its canvas mounts. */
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

/**
 * Converts the workflow in a hidden window running ComfyUI's own frontend, with the same graphToPrompt call that Store Current makes.
 * The graph is loaded into the window's own canvas, which no one else sees, and the window is destroyed once the prompt is made.
 */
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

/** The session momo-minimax starts with each run of ComfyUI, which a restart changes. */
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

/**
 * The prompt and workflow of the kind's workflow file in Settings, converted by ComfyUI's frontend, or the capture already made of it.
 * A capture belongs to the run of ComfyUI that made it, since the frontend converts with the nodes that run loaded, so a restarted ComfyUI converts the file again.
 */
export const captureComfyWorkflow = async (kind: MomoKindId) => {
  const { url, workflowPaths } = getConfig().comfy;
  const comfyUrl = url.trim().replace(/\/+$/, "");
  // Settings holds files only for the kinds Medior knows, and momo-minimax can list others.
  const filePath = (workflowPaths[kind] ?? "").trim().replace(/^"(.*)"$/, "$1");

  if (!comfyUrl) throw new Error("Set ComfyUI's address in Settings first.");
  if (!filePath) throw new Error(`Choose the ${kind} workflow file in Settings first.`);

  const comfySession = await getComfySession(comfyUrl);
  const workflowText = await fs.readFile(filePath, "utf8");
  const key = createHash("sha256")
    .update(`${comfyUrl}\n${comfySession}\n${workflowText}`)
    .digest("hex");

  if (captures.get(kind)?.key !== key) {
    const pending = capture(comfyUrl, workflowText);

    captures.set(kind, { key, pending });

    // A failed capture isn't kept, so the next one tries again.
    pending.catch(() => {
      if (captures.get(kind)?.pending === pending) captures.delete(kind);
    });
  }

  return await captures.get(kind).pending;
};
