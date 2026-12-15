import { reaction } from "mobx";
import {
  ExtendedModel,
  getRootStore,
  model,
  modelAction,
  modelFlow,
  objectToMapTransform,
  prop,
} from "mobx-keystone";
import { _FileCollectionSearch } from "medior/store/_generated";
import { File, ResultFileLoader, RootStore } from "medior/store";
import { asyncAction } from "medior/utils/client";

@model("medior/FileCollectionSearch")
export class FileCollectionSearch extends ExtendedModel(_FileCollectionSearch, {
  _maxSize: prop<number>(null),
  _minSize: prop<number>(null),
  files: prop<Record<string, File>>(() => ({}))
    .withTransform(objectToMapTransform<File>())
    .withSetter(),
}) {
  private fileLoader = new ResultFileLoader(this);

  onInit() {
    super.onInit();

    reaction(
      () => [this.results, getRootStore<RootStore>(this)?.collection.manager.currentCollections],
      () => this.loadFiles(),
    );
  }

  @modelAction
  _reset() {
    this.reset();
    this._maxSize = null;
    this._minSize = null;
  }

  @modelAction
  _setMaxSize(val: number) {
    this.setMaxSize(Number.isFinite(val) ? val * 1024 : null);
    this._maxSize = val;
  }

  @modelAction
  _setMinSize(val: number) {
    this.setMinSize(Number.isFinite(val) ? val * 1024 : null);
    this._minSize = val;
  }

  @modelAction
  afterApplySearchProps(searchProps: Record<string, any>) {
    this._maxSize = Number.isFinite(searchProps.maxSize) ? searchProps.maxSize / 1024 : null;
    this._minSize = Number.isFinite(searchProps.minSize) ? searchProps.minSize / 1024 : null;
  }

  @modelFlow
  loadFiles = asyncAction(async () => {
    const manager = getRootStore<RootStore>(this).collection.manager;
    const collections =
      this === manager.search ? [...this.results, ...manager.currentCollections] : this.results;

    await this.fileLoader.load(collections.flatMap((c) => c.previewIds));
  });
}
