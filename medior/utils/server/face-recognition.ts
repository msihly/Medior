import path from "path";
import { serverShutdownSignal } from "trabecula/utils/process";
import type { FaceBox, FaceImage } from "medior/utils/common";
import { Config, getConfig } from "medior/utils/server/config";
import { withHeifFallback } from "medior/utils/server/image-task";
import { loadModelFiles, ModelFile } from "medior/utils/server/model-files";
import { runNativeTask } from "medior/utils/server/native-task";
import { workSignal } from "medior/utils/server/work-signal";

export type FaceDevice = Config["file"]["similarity"]["face"]["device"];

export interface FaceTask {
  detectorPath: string;
  device: FaceDevice;
  image: string | Buffer;
  minScore: number;
  recognizerPath: string;
}

export interface FaceTaskResult extends FaceImage {
  device: FaceDevice;
  faces: Array<{ box: FaceBox; descriptor: Float32Array; score: number }>;
}

interface DetectOptions {
  image?: string | Buffer;
  onProgress?: (message: string, percent?: number) => void;
  signal?: AbortSignal;
}

const FACE_MODEL_FILES: ModelFile[] = [
  {
    bytes: 16_923_827,
    fileName: "scrfd-10g.onnx",
    sha256: "5838f7fe053675b1c7a08b633df49e7af5495cee0493c7dcf6697200b85b5b91",
    url: "https://huggingface.co/immich-app/antelopev2/resolve/51ca7e153bccebdbae224779e23c9c243e2fec85/detection/model.onnx",
  },
  {
    bytes: 455_533_594,
    fileName: "lvface-b.onnx",
    sha256: "9d834ed8e927fd35b9123b2bf97c40aad05785b1f9ecfb1c4c1f6242d38d1382",
    url: "https://huggingface.co/bytedance-research/LVFace/resolve/b12702ab1f5c721748e054a66dc90e1edd1f0724/LVFace-B_Glint360K/LVFace-B_Glint360K.onnx",
  },
];

let loadedDevice: { requested: FaceDevice; resolved: FaceDevice } = null;

export const getFaceDevice = () => {
  const { device } = getConfig().file.similarity.face;
  return loadedDevice?.requested === device ? loadedDevice.resolved : device;
};

export const loadFaceModelFiles = (options: Pick<DetectOptions, "onProgress" | "signal">) =>
  loadModelFiles({
    ...options,
    files: FACE_MODEL_FILES,
    folder: path.resolve(getConfig().file.similarity.modelCachePath, "medior-faces"),
    getIsDownloadAllowed: () => getConfig().file.similarity.face.modelDownloads,
    modelLabel: "face recognition",
    settingsPath: "Settings → Vectors → Faces",
  });

export const detectImageFaces = async (
  filePath: string,
  {
    image = filePath,
    onProgress,
    signal = workSignal.getStore() ?? serverShutdownSignal,
  }: DetectOptions = {},
) => {
  const { face } = getConfig().file.similarity;
  const [detectorPath, recognizerPath] = await loadFaceModelFiles({ onProgress, signal });

  const detect = (decoded?: Buffer) => {
    const task: FaceTask = {
      detectorPath,
      device: face.device,
      image: decoded ?? image,
      minScore: face.minScore,
      recognizerPath,
    };

    return runNativeTask<FaceTaskResult>("face", task, signal, onProgress);
  };

  const result = await withHeifFallback(filePath, signal, detect);

  loadedDevice = { requested: face.device, resolved: result.device };

  return result;
};

export const decodeDescriptor = (value: string) =>
  new Float32Array(new Uint8Array(Buffer.from(value, "base64")).buffer);

export const encodeDescriptor = ({ buffer, byteLength, byteOffset }: Float32Array) =>
  Buffer.from(buffer, byteOffset, byteLength).toString("base64");
