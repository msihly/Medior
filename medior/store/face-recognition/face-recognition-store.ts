import autoBind from "auto-bind";
import { computed } from "mobx";
import { getRootStore, Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import * as db from "medior/_generated/server";
import { File, RootStore } from "medior/store";
import { asyncAction, makeQueue, toast } from "medior/utils/client";
import { isDeepEqual, mergeDetectedFaces, PromiseQueue } from "medior/utils/common";
import {
  getIsStillImage,
  getThumbNtfsIdentity,
  rpc,
  sortByStoredNtfsIdentity,
} from "medior/utils/server";
import { FaceModel } from ".";

@model("medior/FaceRecognitionStore")
export class FaceRecognitionStore extends Model({
  activeFile: prop<File | null>(null).withSetter(),
  detectedFaces: prop<FaceModel[]>(() => []).withSetter(),
  isDetecting: prop<boolean>(false).withSetter(),
  isModalOpen: prop<boolean>(false).withSetter(),
  isPreparingAutoDetect: prop<boolean>(false).withSetter(),
  isSaving: prop<boolean>(false).withSetter(),
}) {
  autoDetectQueue = new PromiseQueue();
  private openRevision = 0;
  private prepareAbortController: AbortController = null;

  onInit() {
    autoBind(this);
  }

  @modelAction
  cancelAutoDetectPreparation() {
    this.prepareAbortController?.abort();
    this.prepareAbortController = null;
    this.setIsPreparingAutoDetect(false);
  }

  @modelAction
  clearQueue() {
    this.autoDetectQueue.cancel();
    this.autoDetectQueue = new PromiseQueue();
  }

  @modelFlow
  addFilesToAutoDetectQueue = asyncAction(async (fileIds: string[]) => {
    this.cancelAutoDetectPreparation();

    const controller = new AbortController();

    this.prepareAbortController = controller;
    this.setIsPreparingAutoDetect(true);

    try {
      const filesRes = await rpc.listFile(
        { args: { filter: { id: fileIds } } },
        { signal: controller.signal },
      );

      controller.signal.throwIfAborted();

      if (!filesRes?.success) throw new Error("Failed to load files");

      const images = filesRes.data.items.filter(getIsStillImage);

      if (!images.length) throw new Error("No images found");

      makeQueue({
        action: async (item) => {
          const res = await this.autoDetectFaces(item);
          if (!res.success) throw new Error(res.error);
        },
        items: sortByStoredNtfsIdentity(images, getThumbNtfsIdentity),
        logPrefix: "Facial Recognition:",
        logSuffix: "images",
        onComplete: () => null,
        queue: this.autoDetectQueue,
      });
    } catch (error) {
      if (!controller.signal.aborted) toast.error(error);
    } finally {
      if (this.prepareAbortController === controller) {
        this.prepareAbortController = null;
        this.setIsPreparingAutoDetect(false);
      }
    }
  });

  @modelFlow
  autoDetectFaces = asyncAction(async (file: Pick<db.FileSchema, "id" | "tagIds">) => {
    const detectedRes = await rpc.detectFaces({ fileId: file.id });
    if (!detectedRes.success) throw new Error(`Error finding matches: ${detectedRes.error}`);

    const { faces, hash, image } = detectedRes.data;
    if (!faces.length) return;

    const savedRes = await rpc.listFaceModels({ ids: [file.id] });
    if (!savedRes.success) throw new Error(`Error loading faces: ${savedRes.error}`);

    const faceModels = mergeDetectedFaces<db.FaceModel>(savedRes.data, faces, image).filter(
      ({ tagId }) => tagId,
    );

    if (
      !faceModels.length ||
      (isDeepEqual(faceModels, savedRes.data) &&
        faceModels.every(({ tagId }) => file.tagIds.includes(tagId)))
    )
      return;

    const registerRes = await this.registerFaces({
      expectedFaces: savedRes.data,
      expectedHash: hash,
      faceModels,
      file,
    });
    if (!registerRes.success) throw new Error(`Error registering faces: ${registerRes.error}`);
  });

  @modelFlow
  open = asyncAction(async (fileId: string) => {
    const revision = ++this.openRevision;

    const res = await rpc.listFile({ args: { filter: { id: fileId }, withCount: false } });
    if (this.isModalOpen || revision !== this.openRevision) return;

    if (!res.success) throw new Error(res.error);

    const file = res.data.items[0];
    if (!file) throw new Error("File no longer exists");
    if (!getIsStillImage(file)) throw new Error("Face recognition only works on still images");

    this.setActiveFile(new File(file));
    this.setIsModalOpen(true);
  });

  @modelFlow
  registerDetectedFaces = asyncAction(
    async ({
      expectedFaces,
      onSaved,
    }: {
      expectedFaces: db.FaceModel[];
      onSaved: (faceModels: db.FaceModel[]) => void;
    }) => {
      this.setIsSaving(true);

      try {
        const res = await this.registerFaces({
          expectedFaces,
          expectedHash: this.activeFile.hash,
          faceModels: this.detectedFaces
            .filter(({ selectedTag }) => selectedTag)
            .map(({ box, descriptors, fileId, model, selectedTag }) => ({
              box: { ...box },
              descriptors,
              fileId,
              model,
              tagId: selectedTag.id,
            })),
          file: this.activeFile,
          onSaved,
        });

        if (!res.success) throw new Error(res.error);
      } finally {
        this.setIsSaving(false);
      }
    },
  );

  @modelFlow
  registerFaces = asyncAction(
    async ({
      expectedFaces,
      expectedHash,
      faceModels,
      file,
      onSaved,
    }: {
      expectedFaces: db.FaceModel[];
      expectedHash: string;
      faceModels: db.FaceModel[];
      file: Pick<db.FileSchema, "id" | "tagIds">;
      onSaved?: (faceModels: db.FaceModel[]) => void;
    }) => {
      const newTagIds = [...new Set(faceModels.map(({ tagId }) => tagId))].filter(
        (tagId) => !file.tagIds.includes(tagId),
      );
      let addedTagIds: string[] = [];

      if (newTagIds.length > 0) {
        const tagsRes = await rpc.listTag({ filter: { id: newTagIds } });
        if (!tagsRes.success) throw new Error(tagsRes.error);

        addedTagIds = tagsRes.data.map((tag) => tag.id);
      }

      const res = await rpc.setFileFaceModels({
        expectedFaces,
        expectedHash,
        faceModels,
        id: file.id,
      });
      if (!res.success) throw new Error(res.error);

      onSaved?.(faceModels);

      if (addedTagIds.length > 0) {
        const edited = await getRootStore<RootStore>(this).file.editFileTags({
          addedTagIds,
          fileIds: [file.id],
        });

        if (!edited.success) throw new Error(edited.error);
      }
    },
  );

  @computed
  get isDisabled() {
    return this.isDetecting || this.isSaving;
  }
}
