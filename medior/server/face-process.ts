import fs from "fs/promises";
import type { InferenceSession } from "onnxruntime-node";
import { FaceBox, getBoxOverlap } from "medior/utils/common/faces";
import type { FaceDevice, FaceTask, FaceTaskResult } from "medior/utils/server/face-recognition";
import { sharp } from "medior/utils/server/images";
import { loadWithCpuFallback } from "medior/utils/server/model-downloads";
import { NativeWorkerProgress, registerNativeWorker } from "medior/utils/server/native-worker";

const ALIGNED_POINTS = [
  { x: 38.2946, y: 51.6963 },
  { x: 73.5318, y: 51.5014 },
  { x: 56.0252, y: 71.7366 },
  { x: 41.5493, y: 92.3655 },
  { x: 70.7299, y: 92.2041 },
];
const ALIGNED_SIZE = 112;
const ANCHORS_PER_CELL = 2;
const DESCRIPTOR_SIZE = 512;
const DETECTION_SIZE = 640;
const DETECTION_STRIDES = [8, 16, 32];
const MAX_DETECTION_OVERLAP = 0.4;
const RECOGNITION_BATCH_SIZE = 16;

interface DetectedFace {
  box: FaceBox;
  points: Point[];
  score: number;
}

interface LoadedModels {
  detector: InferenceSession;
  device: FaceDevice;
  key: string;
  recognizer: InferenceSession;
}

interface Pixels {
  data: Buffer;
  height: number;
  width: number;
}

interface Point {
  x: number;
  y: number;
}

let models: LoadedModels = null;
let ort: typeof import("onnxruntime-node");

const releaseModels = async () => {
  if (!models) return;

  const { detector, recognizer } = models;

  models = null;

  for (const result of await Promise.allSettled([detector.release(), recognizer.release()])) {
    if (result.status === "rejected")
      console.error(`Failed to release a face model: ${result.reason.message}`);
  }
};

const runModel = async (session: InferenceSession, data: Float32Array, shape: number[]) => {
  try {
    return await session.run({
      [session.inputNames[0]]: new ort.Tensor("float32", data, shape),
    });
  } catch (error) {
    await releaseModels();

    throw error;
  }
};

const loadModels = async (
  { detectorPath, device, recognizerPath }: FaceTask,
  onProgress: NativeWorkerProgress,
) => {
  const key = `${detectorPath}:${recognizerPath}:${device}`;

  if (models?.key === key) return models;

  await releaseModels();

  ort ??= require("onnxruntime-node");

  const loadOnDevice = async (loadDevice: FaceDevice): Promise<LoadedModels> => {
    const options: InferenceSession.SessionOptions =
      loadDevice === "dml"
        ? { enableMemPattern: false, executionMode: "sequential", executionProviders: ["dml"] }
        : { executionProviders: ["cpu"] };

    const detector = await ort.InferenceSession.create(detectorPath, options);

    try {
      const recognizer = await ort.InferenceSession.create(recognizerPath, options);
      return { detector, device: loadDevice, key, recognizer };
    } catch (error) {
      await detector.release();
      throw error;
    }
  };

  onProgress("Loading face recognition models.");

  models = await loadWithCpuFallback(device, "face recognition", loadOnDevice, () =>
    onProgress("Face recognition couldn't load on the GPU. Loading it on the CPU."),
  );

  return models;
};

const detectFaces = async (
  detector: InferenceSession,
  { data, height, width }: Pixels,
  minScore: number,
) => {
  const planeSize = DETECTION_SIZE ** 2;
  const input = new Float32Array(3 * planeSize).fill(-127.5 / 128);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let channel = 0; channel < 3; channel++)
        input[channel * planeSize + y * DETECTION_SIZE + x] =
          (data[(y * width + x) * 3 + channel] - 127.5) / 128;
    }
  }

  const outputs = await runModel(detector, input, [1, 3, DETECTION_SIZE, DETECTION_SIZE]);

  const values = detector.outputNames.map((name) => outputs[name].data as Float32Array);
  if (values.length !== DETECTION_STRIDES.length * 3)
    throw new Error(`Unexpected face detection output count: ${values.length}.`);

  const candidates: DetectedFace[] = [];

  for (const [level, stride] of DETECTION_STRIDES.entries()) {
    const scores = values[level];
    const edges = values[level + DETECTION_STRIDES.length];
    const points = values[level + DETECTION_STRIDES.length * 2];
    const cellsPerRow = DETECTION_SIZE / stride;

    for (let index = 0; index < scores.length; index++) {
      if (!(scores[index] >= minScore)) continue;

      const cell = Math.floor(index / ANCHORS_PER_CELL);
      const centerX = (cell % cellsPerRow) * stride;
      const centerY = Math.floor(cell / cellsPerRow) * stride;
      const [left, top, right, bottom] = edges.subarray(index * 4, index * 4 + 4);

      candidates.push({
        box: {
          height: (top + bottom) * stride,
          width: (left + right) * stride,
          x: centerX - left * stride,
          y: centerY - top * stride,
        },
        points: ALIGNED_POINTS.map((_, pointIndex) => ({
          x: centerX + points[index * 10 + pointIndex * 2] * stride,
          y: centerY + points[index * 10 + pointIndex * 2 + 1] * stride,
        })),
        score: scores[index],
      });
    }
  }

  const kept: DetectedFace[] = [];

  for (const face of candidates.sort((a, b) => b.score - a.score)) {
    if (!kept.some(({ box }) => getBoxOverlap(box, face.box) > MAX_DETECTION_OVERLAP))
      kept.push(face);
  }

  return kept;
};

const scaleToImage = (
  { box, points, score }: DetectedFace,
  scaleX: number,
  scaleY: number,
): DetectedFace => ({
  box: {
    height: box.height * scaleY,
    width: box.width * scaleX,
    x: box.x * scaleX,
    y: box.y * scaleY,
  },
  points: points.map(({ x, y }) => ({ x: x * scaleX, y: y * scaleY })),
  score,
});

const fitBox = (box: FaceBox, height: number, width: number): FaceBox => {
  const x = Math.min(width - 1, Math.max(0, Math.round(box.x)));
  const y = Math.min(height - 1, Math.max(0, Math.round(box.y)));

  return {
    height: Math.max(1, Math.min(height, Math.round(box.y + box.height)) - y),
    width: Math.max(1, Math.min(width, Math.round(box.x + box.width)) - x),
    x,
    y,
  };
};

const getMean = (points: Point[]): Point => ({
  x: points.reduce((sum, { x }) => sum + x, 0) / points.length,
  y: points.reduce((sum, { y }) => sum + y, 0) / points.length,
});

const alignFace = ({ data, height, width }: Pixels, points: Point[], output: Float32Array) => {
  const source = getMean(points);
  const target = getMean(ALIGNED_POINTS);
  let cosine = 0;
  let sine = 0;
  let spread = 0;

  for (const [index, point] of points.entries()) {
    const sourceX = point.x - source.x;
    const sourceY = point.y - source.y;
    const targetX = ALIGNED_POINTS[index].x - target.x;
    const targetY = ALIGNED_POINTS[index].y - target.y;

    cosine += sourceX * targetX + sourceY * targetY;
    sine += sourceX * targetY - sourceY * targetX;
    spread += sourceX ** 2 + sourceY ** 2;
  }

  const scale = spread / (cosine ** 2 + sine ** 2);
  const stepX = cosine * scale;
  const stepY = sine * scale;

  const readPixel = (x: number, y: number, channel: number) =>
    x < 0 || y < 0 || x >= width || y >= height ? 0 : data[(y * width + x) * 3 + channel];

  for (let row = 0; row < ALIGNED_SIZE; row++) {
    for (let column = 0; column < ALIGNED_SIZE; column++) {
      const targetX = column - target.x;
      const targetY = row - target.y;
      const x = stepX * targetX + stepY * targetY + source.x;
      const y = stepX * targetY - stepY * targetX + source.y;
      const left = Math.floor(x);
      const top = Math.floor(y);
      const rightShare = x - left;
      const bottomShare = y - top;

      for (let channel = 0; channel < 3; channel++) {
        const upper =
          readPixel(left, top, channel) * (1 - rightShare) +
          readPixel(left + 1, top, channel) * rightShare;
        const lower =
          readPixel(left, top + 1, channel) * (1 - rightShare) +
          readPixel(left + 1, top + 1, channel) * rightShare;

        output[(channel * ALIGNED_SIZE + row) * ALIGNED_SIZE + column] =
          (upper * (1 - bottomShare) + lower * bottomShare) / 127.5 - 1;
      }
    }
  }
};

const normalizeDescriptor = (values: Float32Array) => {
  const norm = Math.hypot(...values);
  if (!Number.isFinite(norm) || !norm)
    throw new Error("The face recognition model returned invalid values.");

  return Float32Array.from(values, (value) => value / norm);
};

const describeFaces = async (
  recognizer: InferenceSession,
  image: Pixels,
  faces: DetectedFace[],
) => {
  const [inputMetadata] = recognizer.inputMetadata;
  const fixedBatchSize = inputMetadata.isTensor ? Number(inputMetadata.shape[0]) : 0;
  const batchSize = fixedBatchSize > 0 ? fixedBatchSize : RECOGNITION_BATCH_SIZE;

  const descriptors: Float32Array[] = [];
  const faceSize = 3 * ALIGNED_SIZE ** 2;

  for (let start = 0; start < faces.length; start += batchSize) {
    const batch = faces.slice(start, start + batchSize);
    const input = new Float32Array(batch.length * faceSize);

    for (const [index, { points }] of batch.entries())
      alignFace(image, points, input.subarray(index * faceSize, (index + 1) * faceSize));

    const outputs = await runModel(recognizer, input, [
      batch.length,
      3,
      ALIGNED_SIZE,
      ALIGNED_SIZE,
    ]);

    const { data, dims } = outputs[recognizer.outputNames[0]];
    if (dims[0] !== batch.length || dims[1] !== DESCRIPTOR_SIZE)
      throw new Error(`Unexpected face recognition output shape: ${dims.join("x")}.`);

    for (let index = 0; index < batch.length; index++)
      descriptors.push(
        normalizeDescriptor(
          (data as Float32Array).subarray(index * DESCRIPTOR_SIZE, (index + 1) * DESCRIPTOR_SIZE),
        ),
      );
  }

  return descriptors;
};

registerNativeWorker(async (task: FaceTask, onProgress): Promise<FaceTaskResult> => {
  const { detector, device, recognizer } = await loadModels(task, onProgress);

  const input = typeof task.image === "string" ? await fs.readFile(task.image) : task.image;
  const image = sharp(input, { failOn: "none" });
  const { autoOrient, orientation = 1 } = await image.metadata();
  const { height, width } = autoOrient;

  image.rotate().toColorspace("srgb").removeAlpha();

  const readPixels = async (source: typeof image): Promise<Pixels> => {
    const { data, info } = await source.raw().toBuffer({ resolveWithObject: true });
    if (info.channels !== 3) throw new Error(`Unexpected image channel count: ${info.channels}.`);

    return { data, height: info.height, width: info.width };
  };

  const preview = await readPixels(
    image.clone().resize(DETECTION_SIZE, DETECTION_SIZE, { fit: "inside" }),
  );

  const faces = (await detectFaces(detector, preview, task.minScore)).map((face) =>
    scaleToImage(face, width / preview.width, height / preview.height),
  );

  const descriptors = faces.length
    ? await describeFaces(recognizer, await readPixels(image.clone()), faces)
    : [];

  return {
    device,
    faces: faces.map(({ box, score }, index) => ({
      box: fitBox(box, height, width),
      descriptor: descriptors[index],
      score,
    })),
    height,
    orientation,
    width,
  };
});
