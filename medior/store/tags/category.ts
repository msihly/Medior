import { ExtendedModel, model, prop } from "mobx-keystone";
import type { TagSchema } from "medior/_generated/server";
import { _TagCategory } from "medior/store/_generated";

@model("medior/TagCategory")
export class TagCategory extends ExtendedModel(_TagCategory, {
  tagCount: prop<number>(0),
  thumbs: prop<TagSchema["thumb"][]>(() => []),
}) {}
