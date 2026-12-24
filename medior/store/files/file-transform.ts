import { computed } from "mobx";
import { ExtendedModel, model } from "mobx-keystone";
import { _FileTransform } from "medior/store/_generated";
import { getIsAnimated } from "medior/utils/server";

@model("medior/FileTransform")
export class FileTransform extends ExtendedModel(_FileTransform, {}) {
  @computed
  get isAnimated() {
    return getIsAnimated(this.beforeExt) || getIsAnimated(this.afterExt);
  }

  @computed
  get isCopy() {
    return (
      (this.type === "splice" && this.spliceMode !== "replace") ||
      (this.type === "mux" && this.muxPlan?.mode === "copy") ||
      (this.type === "upscale" && this.upscaleMode !== "replace")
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
