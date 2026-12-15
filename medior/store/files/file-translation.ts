import autoBind from "auto-bind";
import { getRootStore, Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import type { RootStore } from "medior/store";
import { asyncAction, toast, toastJobResult } from "medior/utils/client";
import { FileTranslationSource, TranslationDisplay } from "medior/utils/common";
import { rpc } from "medior/utils/server";

@model("medior/FileTranslationStore")
export class FileTranslationStore extends Model({
  display: prop<TranslationDisplay>("translation").withSetter(),
  fileIds: prop<string[]>(() => []),
  isMinimized: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false).withSetter(),
  isSaving: prop<boolean>(false).withSetter(),
  isTranslating: prop<boolean>(false).withSetter(),
  jobId: prop<string>(null).withSetter(),
  sources: prop<FileTranslationSource[]>(null),
  translatedFileIds: prop<string[]>(() => []),
  translationCount: prop<number>(0),
}) {
  private translationId = 0;

  onInit() {
    autoBind(this);
  }

  @modelAction
  close() {
    this.display = "translation";
    this.fileIds = [];
    this.isMinimized = false;
    this.isOpen = false;
    this.sources = null;
  }

  @modelAction
  private markTranslated(fileIds: string[]) {
    this.translatedFileIds = fileIds;
    this.translationCount++;
  }

  @modelAction
  private show(fileIds: string[], sources: FileTranslationSource[]) {
    this.display = "translation";
    this.fileIds = fileIds;
    this.isMinimized = false;
    this.isOpen = true;
    this.sources = sources;
  }

  @modelFlow
  open = asyncAction(
    async ({
      fileIds,
      sources = null,
    }: {
      fileIds: string[];
      sources?: FileTranslationSource[];
    }) => {
      if (!fileIds.length) return;

      this.show([...new Set(fileIds)], sources);

      const res = await this.translate();
      if (!res.success) toast.error(res.error);
    },
  );

  @modelFlow
  save = asyncAction(async () => {
    this.setIsSaving(true);

    try {
      const res = await rpc.saveNameTranslations({
        display: this.display,
        fileIds: [...this.fileIds],
      });
      if (!res.success) throw new Error(res.error);

      this.close();
    } finally {
      this.setIsSaving(false);
    }
  });

  @modelFlow
  translate = asyncAction(async ({ force = false }: { force?: boolean } = {}) => {
    const stores = getRootStore<RootStore>(this);

    const fileIds = [...this.fileIds];
    const translationId = ++this.translationId;

    let jobId: string = null;

    this.setIsTranslating(true);

    try {
      const res = await rpc.startFileTranslation({
        fileIds,
        force,
        sources: this.sources ? [...this.sources] : undefined,
      });
      if (!res.success) throw new Error(res.error);

      jobId = res.data;

      if (translationId === this.translationId) this.setJobId(jobId);

      stores.home.followJob(jobId, toastJobResult);

      await Promise.all(fileIds.map((id) => stores.file.waitForFileRelease(id, jobId)));

      this.markTranslated(fileIds);
    } finally {
      if (translationId === this.translationId) {
        this.setIsTranslating(false);
        this.setJobId(null);

        if (this.isMinimized) {
          if (stores.home.getJobById(jobId))
            toast.success(fileIds.length === 1 ? "Translation stored" : "Translations stored");

          this.close();
        }
      }
    }
  });

  get job() {
    return getRootStore<RootStore>(this).home.getJobById(this.jobId);
  }
}
