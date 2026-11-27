import type { InferenceSession } from "onnxruntime-node";
import type { Config } from "medior/utils/server/config";
import { loadWithCpuFallback } from "medior/utils/server/model-downloads";
import { registerNativeWorker } from "medior/utils/server/native-worker";

type AudioConfig = Config["file"]["similarity"]["audio"];

let ort: typeof import("onnxruntime-node");
let session: InferenceSession;
let sessionKey = "";

const getSession = async (config: AudioConfig, modelPath: string) => {
  const key = `${modelPath}:${config.device}`;

  if (session && sessionKey === key) return session;

  if (session) {
    await session.release();
    session = null;
    sessionKey = "";
  }

  // Packaged apps reach node_modules via NODE_PATH, which require follows and import() doesn't.
  ort ??= require("onnxruntime-node");

  const loadSession = (device: AudioConfig["device"]) =>
    ort.InferenceSession.create(
      modelPath,
      device === "dml"
        ? { enableMemPattern: false, executionMode: "sequential", executionProviders: ["dml"] }
        : { executionProviders: ["cpu"] },
    );

  session = await loadWithCpuFallback(config.device, "audio embeddings", loadSession);
  sessionKey = key;

  return session;
};

registerNativeWorker(
  async (input: { chunks: Float32Array[]; config: AudioConfig; modelPath: string }) => {
    const encoder = await getSession(input.config, input.modelPath);
    const sampleCount = input.chunks[0].length;
    const waveform = new Float32Array(input.chunks.length * sampleCount);

    input.chunks.forEach((chunk, index) => waveform.set(chunk, index * sampleCount));

    const outputs = await encoder.run(
      { waveform: new ort.Tensor("float32", waveform, [input.chunks.length, sampleCount]) },
      [input.config.layer],
    );

    const tokens = outputs[input.config.layer];

    return { data: tokens.data as Float32Array, dims: tokens.dims };
  },
);
