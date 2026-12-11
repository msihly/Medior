import { computed } from "mobx";
import { ExtendedModel, model } from "mobx-keystone";
import { _FileTransform } from "medior/store/_generated";
import { getIsAnimated } from "medior/utils/server";

@model("medior/FileTransform")
export class FileTransform extends ExtendedModel(_FileTransform, {}) {
  /* --------------------------------- GETTERS -------------------------------- */
  @computed
  get isAnimated() {
    return getIsAnimated(this.beforeExt) || getIsAnimated(this.afterExt);
  }

  /** Splices without the replace mode, and muxes made to copy, finalize as copies. */
  @computed
  get isCopy() {
    return (
      (this.type === "splice" && this.spliceMode !== "replace") ||
      (this.type === "mux" && this.muxPlan?.mode === "copy")
    );
  }

  @computed
  get progress() {
    return {
      percent: this.progressPercent ?? 0,
      size: this.progressSize ?? 0,
      time: this.progressTime ?? "",
    };
  }
}
