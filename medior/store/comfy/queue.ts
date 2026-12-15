import autoBind from "auto-bind";
import { getRootStore, Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import type { RootStore } from "medior/store";
import { asyncAction } from "medior/utils/client";
import { MomoQueuePage, MomoQueueRow } from "medior/utils/common";
import { rpc } from "medior/utils/server";

export const COMFY_QUEUE_PAGE_SIZE = 20;

@model("medior/ComfyQueueStore")
export class ComfyQueueStore extends Model({
  filter: prop<"all" | "problems">("all").withSetter(),
  isLoading: prop<boolean>(false).withSetter(),
  loadError: prop<string>("").withSetter(),
  offset: prop<number>(0).withSetter(),
  rows: prop<MomoQueueRow[]>(() => []).withSetter(),
  scope: prop<"current" | "history">("current").withSetter(),
  total: prop<number>(0).withSetter(),
}) {
  private loadRevision = 0;

  onInit() {
    autoBind(this);
  }

  @modelAction
  applyPage(page: MomoQueuePage) {
    this.offset = page.offset;
    this.rows = page.rows;
    this.total = page.total;
  }

  @modelFlow
  loadPage = asyncAction(async ({ offset = this.offset }: { offset?: number } = {}) => {
    const comfy = getRootStore<RootStore>(this).comfy;
    const revision = ++this.loadRevision;

    this.setIsLoading(true);

    try {
      const res = await rpc.getMomoQueuePage({
        filter: this.filter,
        limit: COMFY_QUEUE_PAGE_SIZE,
        offset,
        scope: this.scope,
      });
      if (!res.success) throw new Error(res.error);

      if (revision !== this.loadRevision) return;

      this.applyPage(res.data);
      comfy.applyState({
        dispatch: res.data.dispatch,
        queue_summary: res.data.summary,
        safety: res.data.safety,
      });
      this.setLoadError("");
    } catch (error) {
      if (revision === this.loadRevision) this.setLoadError(error.message);

      throw error;
    } finally {
      if (revision === this.loadRevision) this.setIsLoading(false);
    }
  });
}
