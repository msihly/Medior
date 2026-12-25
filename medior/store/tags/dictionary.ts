import autoBind from "auto-bind";
import { getRootStore, Model, model, modelAction, modelFlow, prop } from "mobx-keystone";
import { RootStore } from "medior/store";
import { asyncAction, derefMobx } from "medior/utils/client";
import {
  getTagDictionaryDecisions,
  getTagDictionaryMatchKey,
  TagDictionaryChoice,
  TagDictionaryPreview,
} from "medior/utils/common";
import { rpc } from "medior/utils/server";

@model("medior/TagDictionaryStore")
export class TagDictionaryStore extends Model({
  decisions: prop<Record<string, string>>(() => ({})).withSetter(),
  isLoading: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false).withSetter(),
  preview: prop<TagDictionaryPreview>(null).withSetter(),
  sectionLabels: prop<string[]>(() => []).withSetter(),
}) {
  private loadRevision = 0;

  onInit() {
    autoBind(this);
  }

  @modelAction
  close() {
    this.loadRevision++;
    this.decisions = {};
    this.isLoading = false;
    this.isOpen = false;
    this.preview = null;
    this.sectionLabels = [];
  }

  @modelAction
  setChoice(key: string, value: string) {
    this.decisions = { ...derefMobx(this.decisions), [key]: value };
  }

  @modelFlow
  importDictionary = asyncAction(async () => {
    const res = await getRootStore<RootStore>(this).tag.manager.importDictionary({
      decisions: derefMobx(this.decisions),
      fingerprint: this.preview.fingerprint,
      sectionLabels: [...this.sectionLabels],
    });
    if (!res.success) throw new Error(res.error);

    this.close();
  });

  @modelFlow
  private loadPreview = asyncAction(
    async ({
      choice,
      decisions,
      sectionLabels,
    }: {
      choice?: TagDictionaryChoice;
      decisions: Record<string, string>;
      sectionLabels: string[] | null;
    }) => {
      const revision = ++this.loadRevision;

      this.setIsLoading(true);

      try {
        const res = await rpc.previewTagDictionary({ decisions, sectionLabels });
        if (revision !== this.loadRevision) return;
        if (!res.success) throw new Error(res.error);

        this.setPreview(res.data);
        this.setSectionLabels(res.data.sectionLabels);
        this.setDecisions(getTagDictionaryDecisions(res.data, decisions, choice));
      } finally {
        if (revision === this.loadRevision) this.setIsLoading(false);
      }
    },
  );

  @modelFlow
  open = asyncAction(async () => {
    this.close();
    this.setIsOpen(true);

    const res = await this.loadPreview({ decisions: {}, sectionLabels: null });

    if (!res.success) {
      this.close();
      throw new Error(res.error);
    }
  });

  @modelFlow
  setAllChoices = asyncAction(async (choice: TagDictionaryChoice) => {
    const preview = derefMobx(this.preview);
    const current = derefMobx(this.decisions);
    const decisions = getTagDictionaryDecisions(preview, current, choice);

    const hasMatchChanges = preview.items.some((item) => {
      const key = getTagDictionaryMatchKey(item.label);
      return !item.isExact && decisions[key] !== current[key];
    });

    this.setDecisions(decisions);

    if (hasMatchChanges) {
      const res = await this.loadPreview({
        choice,
        decisions,
        sectionLabels: [...this.sectionLabels],
      });
      if (!res.success) throw new Error(res.error);
    }
  });

  @modelFlow
  setMatchChoice = asyncAction(async ({ key, value }: { key: string; value: string }) => {
    const decisions = { ...derefMobx(this.decisions), [key]: value };

    this.setDecisions(decisions);

    const res = await this.loadPreview({ decisions, sectionLabels: [...this.sectionLabels] });
    if (!res.success) throw new Error(res.error);
  });

  @modelFlow
  toggleSection = asyncAction(async (label: string) => {
    const sectionLabels = this.sectionLabels.includes(label)
      ? this.sectionLabels.filter((current) => current !== label)
      : [...this.sectionLabels, label];

    this.setSectionLabels(sectionLabels);

    const res = await this.loadPreview({
      decisions: derefMobx(this.decisions),
      sectionLabels,
    });

    if (!res.success) {
      this.setSectionLabels([...this.preview.sectionLabels]);
      throw new Error(res.error);
    }
  });
}
