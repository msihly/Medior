import autoBind from "auto-bind";
import { computed } from "mobx";
import { ExtendedModel, model, modelFlow, prop } from "mobx-keystone";
import { TagSchema } from "medior/_generated/server";
import { _FileCollection } from "medior/store/_generated";
import { asyncAction, reloadItemTags } from "medior/utils/client";

@model("medior/FileCollection")
export class FileCollection extends ExtendedModel(_FileCollection, {
  tags: prop<TagSchema[]>(() => []).withSetter(),
}) {
  onInit() {
    autoBind(this);
  }

  /* ------------------------------ ASYNC ACTIONS ----------------------------- */
  @modelFlow
  reloadTags = asyncAction(async () => {
    await reloadItemTags([this]);
  });

  /* --------------------------------- GETTERS -------------------------------- */
  @computed
  get previewIds() {
    return this.sortedFileIds.slice(0, 8);
  }

  get sortedFileIds() {
    return [...this.fileIdIndexes].sort((a, b) => a.index - b.index).map((f) => f.fileId);
  }
}
