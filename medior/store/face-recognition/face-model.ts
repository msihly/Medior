import autoBind from "auto-bind";
import { computed } from "mobx";
import { Model, model, prop } from "mobx-keystone";
import { TagOption } from "medior/store";
import { colors } from "medior/utils/client";
import { FaceBox } from "medior/utils/common";

@model("medior/FaceModel")
export class FaceModel extends Model({
  box: prop<FaceBox>().withSetter(),
  descriptors: prop<string | null>(null).withSetter(),
  fileId: prop<string>().withSetter(),
  model: prop<string | null>(null).withSetter(),
  selectedTag: prop<TagOption | null>(null).withSetter(),
  tagId: prop<string | null>(null).withSetter(),
}) {
  onInit() {
    autoBind(this);
  }

  @computed
  get boxColor() {
    return this.selectedTag === null
      ? colors.custom.red
      : this.selectedTag?.id !== this.tagId
        ? colors.custom.blue
        : colors.custom.green;
  }
}
