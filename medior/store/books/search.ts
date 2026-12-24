import { reaction } from "mobx";
import { ExtendedModel, model, modelFlow, objectToMapTransform, prop } from "mobx-keystone";
import { _BookSearch } from "medior/store/_generated";
import { File, ResultFileLoader } from "medior/store";
import { asyncAction } from "medior/utils/client";

@model("medior/BookSearch")
export class BookSearch extends ExtendedModel(_BookSearch, {
  files: prop<Record<string, File>>(() => ({}))
    .withTransform(objectToMapTransform<File>())
    .withSetter(),
}) {
  private fileLoader = new ResultFileLoader(this);

  onInit() {
    super.onInit();

    reaction(
      () => this.results,
      () => this.loadFiles(),
    );
  }

  @modelFlow
  loadFiles = asyncAction(async () =>
    this.fileLoader.load(this.results.map((book) => book.coverFileId)),
  );
}
