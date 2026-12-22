import { ExtendedModel, model, modelAction } from "mobx-keystone";
import { _TagCategorySearch, _TagSearch } from "medior/store/_generated";
import { cycleTriState } from "medior/utils/common";

@model("medior/TagCategorySearch")
export class TagCategorySearch extends ExtendedModel(_TagCategorySearch, {}) {}

@model("medior/TagSearch")
export class TagSearch extends ExtendedModel(_TagSearch, {}) {
  @modelAction
  toggleHasRegEx() {
    this.hasRegEx = cycleTriState(this.hasRegEx);
  }
}
