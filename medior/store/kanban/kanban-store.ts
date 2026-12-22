import autoBind from "auto-bind";
import { Model, model, modelAction, modelFlow, objectToMapTransform, prop } from "mobx-keystone";
import type { SortableListMove } from "medior/components";
import { FileCollectionSearch, FileSearch, MediaProgramSearch } from "medior/store";
import { asyncAction, CssColor, derefMobx, toast } from "medior/utils/client";
import {
  debounce,
  DEFAULT_KANBAN_PRIORITY,
  KANBAN_PRIORITIES,
  KANBAN_RELATION_INVERSES,
  KanbanCardDef,
  KanbanColumnDef,
  KanbanLabelDef,
  KanbanLinkDef,
  KanbanLinkType,
  KanbanPriority,
  uuid,
} from "medior/utils/common";
import { rpc } from "medior/utils/server";

export interface KanbanDraft {
  columnId: string;
  id: string | null;
  labelIds: string[];
  links: KanbanLinkDef[];
  notes: string;
  priority: KanbanPriority;
  title: string;
}

export type KanbanLinkSearch = FileCollectionSearch | FileSearch | MediaProgramSearch;

export type KanbanSearchLinkType = Extract<KanbanLinkType, "collection" | "file" | "mediaProgram">;

export const getLinkKey = (link: KanbanLinkDef) => `${link.type}:${link.id}`;

const loadLinkNames = async (links: KanbanLinkDef[]) => {
  const getIds = (type: KanbanLinkDef["type"]) => [
    ...new Set(links.filter((link) => link.type === type).map(({ id }) => id)),
  ];

  const collectionIds = getIds("collection");
  const fileIds = getIds("file");
  const programIds = getIds("mediaProgram");
  const savedSearchIds = getIds("savedSearch");
  const tagIds = getIds("tag");

  const [collections, files, programs, savedSearches, tags] = await Promise.all([
    collectionIds.length
      ? rpc.listFileCollection({ args: { filter: { id: collectionIds }, withCount: false } })
      : null,
    fileIds.length ? rpc.listFile({ args: { filter: { id: fileIds }, withCount: false } }) : null,
    programIds.length
      ? rpc.listMediaProgram({ args: { filter: { id: programIds }, withCount: false } })
      : null,
    savedSearchIds.length
      ? rpc.listSavedSearch({ args: { filter: { id: savedSearchIds }, withCount: false } })
      : null,
    tagIds.length ? rpc.listTag({ filter: { id: tagIds } }) : null,
  ]);

  for (const res of [collections, files, programs, savedSearches, tags]) {
    if (res && !res.success) throw new Error(res.error);
  }

  return [
    ...(collections?.data.items ?? []).map(({ id, title }): [string, string] => [
      `collection:${id}`,
      title,
    ]),
    ...(files?.data.items ?? []).map(({ id, originalName, path }): [string, string] => [
      `file:${id}`,
      originalName || path,
    ]),
    ...(programs?.data.items ?? []).map(({ id, name }): [string, string] => [
      `mediaProgram:${id}`,
      name,
    ]),
    ...(savedSearches?.data.items ?? []).map(({ id, label }): [string, string] => [
      `savedSearch:${id}`,
      label,
    ]),
    ...(tags?.data ?? []).map(({ id, label }): [string, string] => [`tag:${id}`, label]),
  ];
};

const makeLinkSearch = (linkType: KanbanSearchLinkType): KanbanLinkSearch => {
  if (linkType === "collection") return new FileCollectionSearch({});
  else if (linkType === "file") return new FileSearch({});
  else return new MediaProgramSearch({});
};

const moveItem = <T extends { id: string }>(items: T[], id: string, toIndex: number) => {
  const item = items.find((other) => other.id === id);
  if (!item) return items;

  const rest = items.filter((other) => other.id !== id);

  return [...rest.slice(0, toIndex), item, ...rest.slice(toIndex)];
};

const unlinkCards = (card: KanbanCardDef, ids: Set<string>): KanbanCardDef => ({
  ...card,
  links: card.links.filter((link) => link.type !== "card" || !ids.has(link.id)),
});

const syncCardLinks = (other: KanbanCardDef, card: KanbanCardDef): KanbanCardDef => ({
  ...other,
  links: [
    ...unlinkCards(other, new Set([card.id])).links,
    ...card.links
      .filter((link) => link.type === "card" && link.id === other.id)
      .map((link): KanbanLinkDef => ({
        id: card.id,
        relation: KANBAN_RELATION_INVERSES[link.relation],
        type: "card",
      })),
  ],
});

@model("medior/KanbanStore")
export class KanbanStore extends Model({
  columns: prop<KanbanColumnDef[]>(() => []).withSetter(),
  draft: prop<KanbanDraft>(null).withSetter(),
  id: prop<string>(null).withSetter(),
  isLoading: prop<boolean>(false).withSetter(),
  isOpen: prop<boolean>(false).withSetter(),
  labels: prop<KanbanLabelDef[]>(() => []).withSetter(),
  linkNames: prop<Record<string, string>>(() => ({}))
    .withTransform(objectToMapTransform<string>())
    .withSetter(),
  linkSearches: prop<Partial<Record<KanbanSearchLinkType, KanbanLinkSearch>>>(() => ({})),
}) {
  private saveLater: { (): void; cancel: () => void } = null;
  private saving: ReturnType<typeof rpc.updateKanbanBoard> = null;

  onInit() {
    autoBind(this);

    this.saveLater = debounce(this.saveLabelChanges, 500);
  }

  @modelAction
  addDraftLink({ link, name }: { link: KanbanLinkDef; name: string }) {
    const key = getLinkKey(link);
    if (this.draft.links.some((other) => getLinkKey(other) === key)) return;

    this.draft.links = [...derefMobx(this.draft.links), link];
    this.linkNames.set(key, name);
  }

  @modelAction
  changeLabel({ changes, id }: { changes: Partial<Omit<KanbanLabelDef, "id">>; id: string }) {
    this.labels = derefMobx(this.labels).map((label: KanbanLabelDef) =>
      label.id === id ? { ...label, ...changes } : label,
    );

    this.saveLater();
  }

  @modelAction
  closeDraft() {
    this.draft = null;
  }

  @modelAction
  getOrMakeLinkSearch(linkType: KanbanSearchLinkType) {
    this.linkSearches[linkType] ??= makeLinkSearch(linkType);

    return this.linkSearches[linkType];
  }

  @modelAction
  openCard(cardId: string) {
    const column = this.columns.find((other) => other.cards.some((card) => card.id === cardId));
    const card = column?.cards.find((other) => other.id === cardId);
    if (!card) return;

    this.draft = {
      ...derefMobx(card),
      columnId: column.id,
      priority: card.priority ?? DEFAULT_KANBAN_PRIORITY,
    };
  }

  @modelAction
  openNewCard(columnId: string) {
    this.draft = {
      columnId,
      id: null,
      labelIds: [],
      links: [],
      notes: "",
      priority: DEFAULT_KANBAN_PRIORITY,
      title: "",
    };
  }

  @modelAction
  removeDraftLink(key: string) {
    this.draft.links = derefMobx(this.draft.links).filter(
      (link: KanbanLinkDef) => getLinkKey(link) !== key,
    );
  }

  @modelAction
  updateDraft(changes: Partial<Omit<KanbanDraft, "columnId" | "id">>) {
    Object.assign(this.draft, changes);
  }

  @modelFlow
  addColumn = asyncAction(async () => {
    this.setColumns([...derefMobx(this.columns), { cards: [], id: uuid(), title: "New Column" }]);

    await this.save();
  });

  @modelFlow
  addLabel = asyncAction(async () => {
    this.setLabels([...derefMobx(this.labels), { color: null, id: uuid(), label: "New Label" }]);

    await this.save();
  });

  @modelFlow
  changeColumnColor = asyncAction(async ({ color, id }: { color: CssColor | null; id: string }) => {
    this.setColumns(
      derefMobx(this.columns).map((column: KanbanColumnDef) =>
        column.id === id ? { ...column, color } : column,
      ),
    );

    await this.save();
  });

  @modelFlow
  deleteDraftCard = asyncAction(async () => {
    const cardId = this.draft?.id;

    this.closeDraft();

    if (cardId) {
      const ids = new Set([cardId]);

      this.setColumns(
        derefMobx(this.columns).map((column: KanbanColumnDef) => ({
          ...column,
          cards: column.cards
            .filter((card) => card.id !== cardId)
            .map((card) => unlinkCards(card, ids)),
        })),
      );

      await this.save();
    }
  });

  @modelFlow
  loadBoard = asyncAction(async () => {
    this.setIsLoading(true);

    try {
      const res = await rpc.loadKanbanBoard();
      if (!res.success) throw new Error(res.error);

      this.setColumns(res.data.columns);
      this.setId(res.data.id);
      this.setLabels(res.data.labels);

      await this.loadLinkNames();
    } finally {
      this.setIsLoading(false);
    }
  });

  @modelFlow
  loadLinkNames = asyncAction(async () => {
    const links: KanbanLinkDef[] = [
      ...derefMobx(this.columns).flatMap((column: KanbanColumnDef) =>
        column.cards.flatMap((card) => card.links),
      ),
      ...(this.draft ? derefMobx(this.draft.links) : []),
    ].filter((link) => link.type !== "card" && !this.linkNames.has(getLinkKey(link)));
    if (!links.length) return;

    const names = await loadLinkNames(links);

    this.setLinkNames(new Map([...this.linkNames, ...names]));
  });

  @modelFlow
  moveCard = asyncAction(async ({ fromListId, id, toIndex, toListId }: SortableListMove) => {
    const card = this.columns
      .find((column) => column.id === fromListId)
      ?.cards.find((other) => other.id === id);
    if (!card) return;

    const moved: KanbanCardDef = derefMobx(card);

    this.setColumns(
      derefMobx(this.columns).map((column: KanbanColumnDef) => {
        const cards = column.cards.filter((other) => other.id !== id);

        return column.id === toListId
          ? { ...column, cards: [...cards.slice(0, toIndex), moved, ...cards.slice(toIndex)] }
          : { ...column, cards };
      }),
    );

    await this.save();
  });

  @modelFlow
  moveColumn = asyncAction(async ({ id, toIndex }: SortableListMove) => {
    this.setColumns(moveItem(derefMobx(this.columns), id, toIndex));

    await this.save();
  });

  @modelFlow
  removeColumn = asyncAction(async (id: string) => {
    const columns: KanbanColumnDef[] = derefMobx(this.columns);
    const removedIds = new Set(
      columns.find((column) => column.id === id)?.cards.map((card) => card.id) ?? [],
    );

    this.setColumns(
      columns
        .filter((column) => column.id !== id)
        .map((column) => ({
          ...column,
          cards: column.cards.map((card) => unlinkCards(card, removedIds)),
        })),
    );

    await this.save();
  });

  @modelFlow
  removeLabel = asyncAction(async (id: string) => {
    const withoutLabel = (labelIds: string[]) => labelIds.filter((labelId) => labelId !== id);

    this.setLabels(derefMobx(this.labels).filter((label: KanbanLabelDef) => label.id !== id));
    this.setColumns(
      derefMobx(this.columns).map((column: KanbanColumnDef) => ({
        ...column,
        cards: column.cards.map((card) => ({ ...card, labelIds: withoutLabel(card.labelIds) })),
      })),
    );

    if (this.draft) this.updateDraft({ labelIds: withoutLabel(derefMobx(this.draft.labelIds)) });

    await this.save();
  });

  @modelFlow
  renameColumn = asyncAction(async ({ id, title }: { id: string; title: string }) => {
    this.setColumns(
      derefMobx(this.columns).map((column: KanbanColumnDef) =>
        column.id === id ? { ...column, title } : column,
      ),
    );

    await this.save();
  });

  @modelFlow
  resetColumnWidths = asyncAction(async () => {
    this.setColumns(
      derefMobx(this.columns).map((column: KanbanColumnDef) => ({ ...column, width: null })),
    );

    await this.save();
  });

  @modelFlow
  resizeColumn = asyncAction(async ({ id, width }: { id: string; width: number | null }) => {
    this.setColumns(
      derefMobx(this.columns).map((column: KanbanColumnDef) =>
        column.id === id ? { ...column, width } : column,
      ),
    );

    await this.save();
  });

  @modelFlow
  saveDraftCard = asyncAction(async () => {
    const draft: KanbanDraft = derefMobx(this.draft);

    const title = draft.title.trim();
    if (!title) throw new Error("Enter a title.");

    const card: KanbanCardDef = {
      id: draft.id ?? uuid(),
      labelIds: draft.labelIds,
      links: draft.links,
      notes: draft.notes,
      priority: draft.priority,
      title,
    };

    this.setColumns(
      derefMobx(this.columns).map((column: KanbanColumnDef) => {
        const cards = draft.id
          ? column.cards.map((other) => (other.id === card.id ? card : other))
          : column.id === draft.columnId
            ? [...column.cards, card]
            : column.cards;

        return {
          ...column,
          cards: cards.map((other) => (other.id === card.id ? other : syncCardLinks(other, card))),
        };
      }),
    );
    this.closeDraft();

    await this.save();
  });

  @modelFlow
  sortColumnByPriority = asyncAction(async (id: string) => {
    const getRank = (card: KanbanCardDef) =>
      KANBAN_PRIORITIES.indexOf(card.priority ?? DEFAULT_KANBAN_PRIORITY);

    this.setColumns(
      derefMobx(this.columns).map((column: KanbanColumnDef) =>
        column.id === id
          ? { ...column, cards: [...column.cards].sort((a, b) => getRank(a) - getRank(b)) }
          : column,
      ),
    );

    await this.save();
  });

  private async save() {
    this.saveLater.cancel();

    const previous = this.saving;

    this.saving = (async () => {
      await previous;

      return await rpc.updateKanbanBoard({
        args: {
          id: this.id,
          updates: { columns: derefMobx(this.columns), labels: derefMobx(this.labels) },
        },
      });
    })();

    const res = await this.saving;
    if (!res.success) throw new Error(res.error);
  }

  private async saveLabelChanges() {
    try {
      await this.save();
    } catch (error) {
      toast.error(error.message);
    }
  }
}
