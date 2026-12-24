const FACE_BOX_MIN_OVERLAP = 0.3;

export const FACE_MODEL = "lvface-b";

export interface FaceBox {
  height: number;
  width: number;
  x: number;
  y: number;
}

export interface FaceImage {
  height: number;
  orientation: number;
  width: number;
}

interface MergeableFace {
  box: FaceBox;
  descriptors?: string | null;
  model?: string | null;
  selectedTag?: { id: string } | null;
  tagId?: string | null;
}

export const getBoxOverlap = (a: FaceBox, b: FaceBox) => {
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  if (height <= 0 || width <= 0) return 0;

  const sharedArea = height * width;
  return sharedArea / (a.height * a.width + b.height * b.width - sharedArea);
};

const flipBox = (box: FaceBox, { height, orientation, width }: FaceImage): FaceBox => ({
  ...box,
  x: [2, 3, 6, 7].includes(orientation) ? width - box.x - box.width : box.x,
  y: [3, 4, 7, 8].includes(orientation) ? height - box.y - box.height : box.y,
});

const transposeBox = (box: FaceBox, { orientation }: FaceImage): FaceBox =>
  orientation >= 5 ? { height: box.width, width: box.height, x: box.y, y: box.x } : box;

export const toRawBox = (box: FaceBox, image: FaceImage) =>
  transposeBox(flipBox(box, image), image);

export const toUprightBox = (box: FaceBox, image: FaceImage) =>
  flipBox(transposeBox(box, image), image);

export const pairFaces = (
  saved: Pick<MergeableFace, "box" | "model">[],
  detected: Pick<MergeableFace, "box">[],
  image: FaceImage,
) => {
  const pairs = new Map<number, number>();
  const pairedDetections = new Set<number>();

  const candidates = saved
    .flatMap(({ box, model }, savedIndex) => {
      const savedBoxes = model ? [box] : [box, toUprightBox(box, image)];

      return detected.map((face, detectedIndex) => ({
        detectedIndex,
        overlap: Math.max(...savedBoxes.map((savedBox) => getBoxOverlap(savedBox, face.box))),
        savedIndex,
      }));
    })
    .filter(({ overlap }) => overlap >= FACE_BOX_MIN_OVERLAP)
    .sort((a, b) => b.overlap - a.overlap);

  for (const { detectedIndex, savedIndex } of candidates) {
    if (pairs.has(savedIndex) || pairedDetections.has(detectedIndex)) continue;

    pairs.set(savedIndex, detectedIndex);
    pairedDetections.add(detectedIndex);
  }

  return pairs;
};

const getFaceTagId = ({ selectedTag, tagId }: MergeableFace) =>
  selectedTag === undefined ? tagId : selectedTag?.id;

export const mergeDetectedFaces = <T extends MergeableFace>(
  saved: T[],
  detected: T[],
  image: FaceImage,
): T[] => {
  const pairs = pairFaces(saved, detected, image);
  const pairedDetections = new Set(pairs.values());
  const savedTagIds = new Set(saved.map(getFaceTagId).filter(Boolean));

  const suggested = detected.map((face) =>
    savedTagIds.has(getFaceTagId(face)) ? { ...face, selectedTag: null, tagId: null } : face,
  );

  const refreshed = saved.map((face, index) => {
    const match = suggested[pairs.get(index)];
    if (!match) return face;

    const { box, descriptors, model } = match;
    return { ...(face.selectedTag || face.tagId ? face : match), box, descriptors, model };
  });

  return [...refreshed, ...suggested.filter((_, index) => !pairedDetections.has(index))];
};
