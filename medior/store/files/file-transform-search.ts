import autoBind from "auto-bind";
import { reaction } from "mobx";
import { ExtendedModel, model, modelFlow, objectToMapTransform, prop } from "mobx-keystone";
import { _FileTransformSearch } from "medior/store/_generated";
import { File, ResultFileLoader } from "medior/store";
import { asyncAction } from "medior/utils/client";

@model("medior/FileTransformSearch")
export class FileTransformSearch extends ExtendedModel(_FileTransformSearch, {
  files: prop<Record<string, File>>(() => ({}))
    .withTransform(objectToMapTransform<File>())
    .withSetter(),
}) {
  private fileLoader = new ResultFileLoader(this);

  onInit() {
    autoBind(this);

    reaction(
      () => this.results,
      () => this.loadFiles(),
    );
  }

  /* ------------------------------ ASYNC ACTIONS ----------------------------- */
  @modelFlow
  handleFileSelect = asyncAction(
    async ({ hasCtrl, hasShift, id }: { hasCtrl: boolean; hasShift: boolean; id: string }) => {
      const transform = this.getFileTransformByFileId(id);
      if (!transform) throw new Error("File transform not found");

      const res = await this.handleSelect({ hasCtrl, hasShift, id: transform.id });
      if (!res.success) throw new Error(res.error);
    },
  );

  @modelFlow
  listIdsForCarousel = asyncAction(async () => {
    const fileIds = this.results.map((transform) => transform.fileId);
    if (!fileIds.length) throw new Error("No files found");

    return fileIds;
  });

  /** Loads the transformed files, unless they are all loaded already. */
  @modelFlow
  loadFiles = asyncAction(async () =>
    this.fileLoader.load(this.results.map((transform) => transform.fileId)),
  );

  /* ----------------------------- DYNAMIC GETTERS ---------------------------- */
  getFileTransformByFileId(fileId: string) {
    return this.results.find((transform) => transform.fileId === fileId);
  }

  getIsFileSelected(fileId: string) {
    const transform = this.getFileTransformByFileId(fileId);

    return transform ? this.getIsSelected(transform.id) : false;
  }

  getSelectedFileIds(fileId: string) {
    if (!this.getIsFileSelected(fileId)) return [fileId];
    else {
      const selectedIds = new Set(this.selectedIds);

      return this.results
        .filter((transform) => selectedIds.has(transform.id))
        .map((transform) => transform.fileId);
    }
  }
}
