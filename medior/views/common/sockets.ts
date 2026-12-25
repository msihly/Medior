import { useEffect } from "react";
import type { BackgroundOperationSchema, TagSchema } from "medior/_generated/server/models";
import { SocketEmitEvent, SocketEmitEvents } from "medior/_generated/server/socket";
import {
  BookSearch,
  FileCollection,
  FileCollectionSearch,
  FileSearch,
  MediaProgram,
  MediaProgramSearch,
  MusicAlbumSearch,
  MusicArtistSearch,
  MusicItemKind,
  MusicPlaylistSearch,
  TagOption,
  TagSearch,
  tagToOption,
  useStores,
} from "medior/store";
import { getImportTagIndex } from "medior/store/imports/import-tag-index";
import { colors, CssColor, derefMobx } from "medior/utils/client";
import { flashMainWindow } from "medior/utils/client/browser-windows";
import {
  bookChangeAffectsSearch,
  canEnterSearch,
  dateModifiedAffectsSearch,
  sortsAfterPage,
  tagChangesAffectSearch,
} from "medior/utils/client/search-updates";
import { reloadItemTags } from "medior/utils/client/tags";
import { isDeepEqual, MediaProgramCastMember } from "medior/utils/common";
import { socket } from "medior/utils/server";

type ActionResult = { error?: string; success: boolean };

type FilterTagOptions = [TagOption[], (options: TagOption[]) => void];

type MusicSearch = MusicAlbumSearch | MusicArtistSearch | MusicPlaylistSearch;

export interface UseSocketsProps {
  enabled?: boolean;
  view: "carousel" | "home";
}

export const useSockets = ({ enabled = true, view }: UseSocketsProps) => {
  const debug = false;

  const stores = useStores();

  const debugLog = (
    eventName: SocketEmitEvent,
    eventArgs: Parameters<SocketEmitEvents[SocketEmitEvent]>[0],
  ) => debug && console.debug(`[SOCKET] ${eventName}`, eventArgs);

  const logFailure = async (action: Promise<ActionResult>) => {
    const res = await action;
    if (!res.success) console.error(res.error);
  };

  const makeSocket = <T extends SocketEmitEvent>(
    eventName: T,
    callback: (args: Parameters<SocketEmitEvents[T]>[0]) => void,
  ) =>
    // @ts-expect-error
    socket.on(eventName, (eventArgs) => {
      debugLog(eventName, eventArgs);
      callback(eventArgs);
    });

  const updateSearch = (
    search:
      BookSearch | FileCollectionSearch | FileSearch | MediaProgramSearch | MusicSearch | TagSearch,
    updatedKeys: string[],
  ) => {
    if (updatedKeys.length) search.setHasChanges(true);
  };

  const updateBookResult = (search: BookSearch, id: string, updates: Record<string, unknown>) => {
    const book = search.getResult(id);
    const keys = Object.keys(updates);

    updateSearch(
      search,
      keys.filter(
        (key) =>
          bookChangeAffectsSearch(search, key) && (!book || !isDeepEqual(book[key], updates[key])),
      ),
    );

    if (book) {
      book.update(updates);

      if (keys.includes("coverFileId")) logFailure(search.loadFiles());
    }
  };

  const closeDeletedMusicPage = (kind: MusicItemKind, ids: string[]) => {
    const editor = stores.music.editor;

    if (editor.isOpen && editor.kind === kind && ids.includes(editor.item?.id))
      editor.setIsOpen(false);
  };

  const updateMusicPage = (kind: MusicItemKind, id: string, updates: Record<string, unknown>) => {
    const editor = stores.music.editor;

    if (!editor.isOpen || editor.kind !== kind || editor.item?.id !== id) return;

    editor.updateItem(updates);

    if ("fileIds" in updates) logFailure(editor.syncTracks());

    if ("coverFileId" in updates) logFailure(editor.loadCover());
  };

  const reloadMusicPlaylistNames = () => logFailure(stores.music.manager.loadPlaylistNames());

  const updateMusicResult = (search: MusicSearch, id: string, updates: Record<string, unknown>) => {
    const item = search.getResult(id);
    const keys = Object.keys(updates);

    updateSearch(
      search,
      keys.filter((key) => !item || !isDeepEqual(item[key], updates[key])),
    );

    if (item) {
      item.update(updates);

      if (keys.includes("coverFileId")) logFailure(search.loadFiles());
    }
  };

  const removeResults = <
    Search extends {
      results: { id: string }[];
      selectedIds: string[];
      setResults: (results: Search["results"]) => void;
      setSelectedIds: (ids: string[]) => void;
    },
  >(
    search: Search,
    ids: string[],
  ) => {
    const removedIds = new Set(ids);

    if (search.results.some((result) => removedIds.has(result.id)))
      search.setResults(search.results.filter((result) => !removedIds.has(result.id)));

    if (search.selectedIds.some((id) => removedIds.has(id)))
      search.setSelectedIds(search.selectedIds.filter((id) => !removedIds.has(id)));
  };

  const getActiveFileSearches = () => [
    ...(view === "home" ? getHomeFileSearches() : []),
    ...(stores.file.similarity.isOpen ? [stores.file.similarity.search] : []),
    ...(stores.book.editor.isOpen ? [stores.book.editor.files] : []),
    ...(stores.collection.editor.isOpen ? [stores.collection.editor.search] : []),
    ...(stores.comfy.editor.isOpen ? [stores.comfy.editor.recentSearch] : []),
    ...(stores.mediaProgram.editor.isOpen ? [stores.mediaProgram.editor.search] : []),
    ...(stores.music.editor.isOpen ? [stores.music.editor.search] : []),
    ...(stores.music.manager.isOpen ? [stores.music.manager.tracks] : []),
  ];

  const getCardCollections = () =>
    stores.dashboard.getCardSearches(FileCollectionSearch).flatMap((search) => search.results);

  const getCardPrograms = () =>
    stores.dashboard.getCardSearches(MediaProgramSearch).flatMap((search) => search.results);

  const getHomeFileSearches = () => [
    ...stores.file.searches,
    ...stores.dashboard.getCardSearches(FileSearch),
  ];

  const markTagSearchesChanged = () => {
    if (stores.tag.manager.isOpen) stores.tag.manager.search.setHasChanges(true);

    for (const search of stores.dashboard.getCardSearches(TagSearch)) search.setHasChanges(true);
  };

  const updateTagResult = (search: TagSearch, id: string, updates: Record<string, unknown>) => {
    const visibleTag = search.getResult(id);
    const changedKeys = Object.keys(updates).filter(
      (key) => !visibleTag || !isDeepEqual(visibleTag[key], updates[key]),
    );

    updateSearch(search, changedKeys);

    if (changedKeys.length) visibleTag?.update(updates);
  };

  const loadProgramTags = async (program: MediaProgram) => {
    const genreIds = [...program.genreIds];
    const tagIds = [...program.tagIds];
    const res = await stores.tag.listByIds({ ids: [...new Set([...genreIds, ...tagIds])] });
    if (!res.success) throw new Error(res.error);

    const tagsById = new Map(res.data.map((tag) => [tag.id, tag]));

    program.setGenres(genreIds.map((id) => tagsById.get(id)).filter(Boolean));
    program.setTags(tagIds.map((id) => tagsById.get(id)).filter(Boolean));
  };

  const replaceVisibleTags = (tagIds: string[], replacement: TagSchema = null) => {
    const replacedIds = new Set(tagIds);

    const replaceIds = (ids: string[]) => [
      ...new Set(
        ids.flatMap((id) => (!replacedIds.has(id) ? [id] : replacement ? [replacement.id] : [])),
      ),
    ];

    const replaceTags = (tags: TagSchema[]) => [
      ...new Map(
        tags
          .flatMap((tag) => (!replacedIds.has(tag.id) ? [tag] : replacement ? [replacement] : []))
          .map((tag): [string, TagSchema] => [tag.id, tag]),
      ).values(),
    ];

    const replaceTagId = (id: string | null) =>
      !replacedIds.has(id) ? id : (replacement?.id ?? null);

    const replaceCast = (cast: MediaProgramCastMember[]) =>
      cast.map((member) => ({
        ...member,
        character: { ...member.character, tagId: replaceTagId(member.character.tagId) },
        people: member.people.map((person) => ({ ...person, tagId: replaceTagId(person.tagId) })),
      }));

    const hasReplacedId = (ids: string[]) => ids.some((id) => replacedIds.has(id));
    const hasReplacedTag = (tags: { id: string }[]) => tags.some((tag) => replacedIds.has(tag.id));
    const hasReplacedCast = (cast: MediaProgramCastMember[] = []) =>
      cast.some(({ character, people }) =>
        hasReplacedId([character.tagId, ...people.map(({ tagId }) => tagId)]),
      );

    const files = [
      ...getHomeFileSearches().flatMap((search) => search.results),
      ...stores.file.similarity.search.results,
      ...stores.collection.editor.search.results,
      ...stores.collection.manager.selectedFiles,
    ];
    const collections = [
      ...(stores.collection.editor.collection ? [stores.collection.editor.collection] : []),
      ...stores.collection.manager.search.results,
      ...stores.collection.manager.currentCollections,
      ...getCardCollections(),
    ];
    const programs = [
      ...stores.mediaProgram.manager.search.results,
      ...stores.mediaProgram.rankings.search.results,
      ...(stores.mediaProgram.editor.program ? [stores.mediaProgram.editor.program] : []),
      ...getCardPrograms(),
    ];

    for (const item of [...files, ...collections]) {
      if (hasReplacedId(item.tagIds)) item.update({ tagIds: replaceIds(item.tagIds) });

      if (hasReplacedTag(item.tags)) item.setTags(replaceTags(item.tags));
    }

    for (const program of programs) {
      if (hasReplacedId(program.castTagIds))
        program.update({ castTagIds: replaceIds(program.castTagIds) });

      if (hasReplacedId(program.genreIds))
        program.update({ genreIds: replaceIds(program.genreIds) });

      if (replacedIds.has(program.tagId)) program.update({ tagId: replaceTagId(program.tagId) });

      if (hasReplacedCast(program.meta?.cast)) {
        const meta = derefMobx(program.meta);
        program.update({ meta: { ...meta, cast: replaceCast(meta.cast) } });
      }

      if (hasReplacedId(program.tagIds)) program.update({ tagIds: replaceIds(program.tagIds) });

      if (hasReplacedTag(program.genres)) program.setGenres(replaceTags(program.genres));

      if (hasReplacedTag(program.tags)) program.setTags(replaceTags(program.tags));
    }

    if (hasReplacedTag(stores.collection.editor.tags))
      logFailure(stores.collection.editor.loadTags());
  };

  const refreshOpenTagEditors = (tagIds: string[]) => {
    [stores.tag.editor, stores.tag.subEditor].forEach((editor) => {
      if (editor.isOpen && editor.tag?.id && tagIds.includes(editor.tag.id)) {
        logFailure(editor.loadTag({ id: editor.tag.id, preserveChanges: true }));
      }
    });
  };

  const handleMergedTagEditors = ({
    newTagId,
    oldTagId,
  }: {
    newTagId: string;
    oldTagId: string;
  }) => {
    [stores.tag.editor, stores.tag.subEditor].forEach((editor) => {
      if (!editor.isOpen || !editor.tag?.id) return;

      if (editor.tag.id === oldTagId || editor.tag.id === newTagId) {
        logFailure(editor.loadTag({ id: newTagId, preserveChanges: true }));
      }
    });
  };

  const closeDeletedTagEditors = (tagIds: string[]) => {
    [stores.tag.editor, stores.tag.subEditor].forEach((editor) => {
      if (editor.isOpen && editor.tag?.id && tagIds.includes(editor.tag.id)) {
        editor.setIsOpen(false);
      }
    });
  };

  const getFilterTagOptions = (): FilterTagOptions[] => [
    ...stores.file.searches.map((search): FilterTagOptions => [search.tags, search.setTags]),
    [stores.collection.manager.search.tags, stores.collection.manager.search.setTags],
    [stores.collection.editor.search.tags, stores.collection.editor.search.setTags],
    [stores.mediaProgram.editor.genres, stores.mediaProgram.editor.setGenres],
    [stores.mediaProgram.manager.search.cast, stores.mediaProgram.manager.search.setCast],
    [stores.mediaProgram.manager.search.genres, stores.mediaProgram.manager.search.setGenres],
    [stores.mediaProgram.manager.search.tags, stores.mediaProgram.manager.search.setTags],
    [stores.mediaProgram.rankings.filter.cast, stores.mediaProgram.rankings.filter.setCast],
    [stores.mediaProgram.rankings.filter.genres, stores.mediaProgram.rankings.filter.setGenres],
    [stores.mediaProgram.rankings.filter.tags, stores.mediaProgram.rankings.filter.setTags],
    [stores.tag.manager.search.tags, stores.tag.manager.search.setTags],
  ];

  const updateFilterTagOptions = (updates: Map<string, Partial<TagOption>>) => {
    for (const [options, setOptions] of getFilterTagOptions()) {
      const nextOptions = options.map((option) =>
        updates.has(option.id) ? { ...option, ...updates.get(option.id) } : option,
      );

      if (!isDeepEqual(options, nextOptions)) setOptions(nextOptions);
    }
  };

  const updateVisibleTagData = (updates: Map<string, Partial<TagSchema>>) => {
    const updateTags = (tags: TagSchema[], setTags: (tags: TagSchema[]) => void) => {
      if (
        tags.some((tag) =>
          Object.entries(updates.get(tag.id) ?? {}).some(
            ([key, value]) => !isDeepEqual(tag[key], value),
          ),
        )
      )
        setTags(
          tags.map((tag) => (updates.has(tag.id) ? { ...tag, ...updates.get(tag.id) } : tag)),
        );
    };

    for (const file of getHomeFileSearches().flatMap((search) => search.results))
      updateTags(file.tags, file.setTags);

    for (const file of stores.file.similarity.search.results) updateTags(file.tags, file.setTags);

    for (const collection of getCardCollections()) updateTags(collection.tags, collection.setTags);

    if (stores.collection.editor.isOpen) {
      for (const file of stores.collection.editor.search.results)
        updateTags(file.tags, file.setTags);

      const collection = stores.collection.editor.collection;

      if (collection) updateTags(collection.tags, collection.setTags);

      for (const tag of stores.collection.editor.tags)
        if (updates.has(tag.id)) tag.update(updates.get(tag.id));
    }

    if (stores.collection.manager.isOpen) {
      for (const file of stores.collection.manager.selectedFiles)
        updateTags(file.tags, file.setTags);

      for (const collection of stores.collection.manager.search.results)
        updateTags(collection.tags, collection.setTags);

      for (const collection of stores.collection.manager.currentCollections)
        updateTags(collection.tags, collection.setTags);
    }

    for (const program of [
      ...(stores.mediaProgram.manager.isOpen ? stores.mediaProgram.manager.search.results : []),
      ...(stores.mediaProgram.rankings.isOpen ? stores.mediaProgram.rankings.search.results : []),
      ...(stores.mediaProgram.editor.program ? [stores.mediaProgram.editor.program] : []),
      ...getCardPrograms(),
    ]) {
      updateTags(program.genres, program.setGenres);
      updateTags(program.tags, program.setTags);
    }
  };

  const removeFilterTagOptions = (tagIds: string[]) => {
    const removedIds = new Set(tagIds);

    for (const [options, setOptions] of getFilterTagOptions())
      setOptions(options.filter((tag) => !removedIds.has(tag.id)));
  };

  const replaceMergedFilterTagOptions = (mergedTag: TagSchema, oldTagId: string) => {
    const newTag = tagToOption(mergedTag);
    const newTagId = mergedTag.id;

    const replace = (options: TagOption[], setOptions: (options: TagOption[]) => void) => {
      if (!options.some((tag) => tag.id === oldTagId || tag.id === newTagId)) return;

      const retainedSearchType =
        options.find((tag) => tag.id === newTagId)?.searchType ??
        options.find((tag) => tag.id === oldTagId)?.searchType ??
        newTag.searchType;

      const replacement = { ...newTag, searchType: retainedSearchType };
      const seen = new Set<string>();
      const nextOptions = options
        .map((tag) => (tag.id === oldTagId || tag.id === newTagId ? replacement : tag))
        .filter((tag) => {
          if (seen.has(tag.id)) return false;

          seen.add(tag.id);

          return true;
        });

      setOptions(nextOptions);
    };

    for (const [options, setOptions] of getFilterTagOptions()) replace(options, setOptions);
  };

  const reloadVisibleTagChips = async (fileIds: string[]) => {
    const requestedIds = new Set(fileIds);
    const files = [
      ...getHomeFileSearches().flatMap((search) => search.results),
      ...(stores.file.similarity.isOpen ? stores.file.similarity.search.results : []),
      ...(stores.collection.editor.isOpen ? stores.collection.editor.search.results : []),
      ...(stores.collection.manager.isOpen ? stores.collection.manager.selectedFiles : []),
    ].filter((file) => requestedIds.has(file.id));

    try {
      await reloadItemTags(files);
    } catch (error) {
      console.error(error);
    }
  };

  const setupSockets = () => {
    socket.connect();

    makeSocket("onBackgroundOperationUpdated", ({ id, updates }) => {
      const current = stores.home.backgroundOperations.find((operation) => operation.id === id);

      if (current || (updates?.type && updates.dateCreated))
        stores.home.updateBackgroundOperation({
          ...current,
          ...updates,
          id,
        } as BackgroundOperationSchema);
      else logFailure(stores.home.loadBackgroundActivity());
    });

    makeSocket("onNotificationCreated", (notification) => {
      stores.home.addNotification(notification);

      if (view === "home" && (notification.type === "error" || notification.isWaiting))
        flashMainWindow();
    });

    makeSocket("onNotificationDeleted", ({ ids }) => stores.home.removeNotifications(ids));

    makeSocket("onNotificationsRead", ({ ids }) => stores.home.markNotificationsRead(ids));

    makeSocket("onReloadBackgroundActivity", () =>
      logFailure(stores.home.loadBackgroundActivity()),
    );

    makeSocket("onFileLocksUpdated", stores.file.updateFileLocks);

    makeSocket("onJobTranscriptUpdated", stores.home.updateJobTranscript);

    makeSocket("onJobUpdated", stores.home.updateJob);

    makeSocket("onFilesArchived", ({ fileIds }) => {
      stores.file.similarity.removeFiles(fileIds);

      if (view === "carousel" || stores.collection.manager.isTriagerOpen)
        stores.carousel.removeFiles(fileIds);

      if (view !== "carousel") {
        for (const search of getHomeFileSearches()) search.removeFiles(fileIds);

        stores.file.videoTransformer.removeQueueFiles(fileIds);

        if (stores.file.videoTransformer.isOpen) {
          logFailure(stores.file.videoTransformer.loadQueueCount());
          logFailure(stores.file.videoTransformer.loadActiveTransform({ isBackground: true }));
        }
      }
    });

    makeSocket("onFilesDeleted", ({ fileIds }) => {
      stores.file.similarity.removeFiles(fileIds);

      stores.file.updateArchivedFileIds(fileIds, false);

      if (view === "carousel" || stores.collection.manager.isTriagerOpen)
        stores.carousel.removeFiles(fileIds);

      if (view !== "carousel") {
        if (stores.collection.manager.isOpen) stores.collection.manager.search.setHasChanges(true);

        for (const search of stores.dashboard.getCardSearches(FileCollectionSearch))
          search.setHasChanges(true);

        stores.comfy.editor.recentSearch.removeFiles(fileIds);
        stores.collection.manager.setSelectedFiles(
          stores.collection.manager.selectedFiles.filter((file) => !fileIds.includes(file.id)),
        );
        stores.file.videoTransformer.removeQueueFiles(fileIds);

        if (stores.file.videoTransformer.isOpen) {
          logFailure(stores.file.videoTransformer.loadQueueCount());
          logFailure(stores.file.videoTransformer.loadActiveTransform({ isBackground: true }));
        }

        for (const search of getHomeFileSearches()) {
          search.removeFiles(fileIds);
          search.setHasChanges(true);
        }
      }
    });

    const handleFilesUpdated = ({
      fileIds,
      updates,
    }: Parameters<SocketEmitEvents["onFilesUpdated"]>[0]) => {
      if (view !== "carousel") {
        getActiveFileSearches().forEach((search) => {
          const isIdSearch = search.forcePages || search.ids.length > 0;
          const visibleFiles = fileIds.map((id) => search.getResult(id)).filter(Boolean);
          const hasEnteringFiles =
            !isIdSearch &&
            visibleFiles.length < fileIds.length &&
            canEnterSearch(search, updates) &&
            !sortsAfterPage(search, updates);

          updateSearch(
            search,
            Object.keys(updates).filter(
              (key) =>
                (key !== "dateModified" || dateModifiedAffectsSearch(search)) &&
                (hasEnteringFiles ||
                  visibleFiles.some((file) => !isDeepEqual(file[key], updates[key]))),
            ),
          );

          if (!isIdSearch && !canEnterSearch(search, updates)) search.removeFiles(fileIds);
        });
      }

      stores.file.updateVisibleFiles(fileIds, updates);

      for (const id of fileIds) {
        stores.file.videoTransformer.search.files.get(id)?.update(updates);

        if (stores.file.videoTransformer.activeFile?.id === id)
          stores.file.videoTransformer.activeFile.update(updates);
      }

      if (typeof updates.isArchived === "boolean")
        stores.file.updateArchivedFileIds(fileIds, updates.isArchived);

      if (view !== "carousel" && updates.tagIds) reloadVisibleTagChips(fileIds);
    };

    makeSocket("onFileUpdated", ({ id, updates }) =>
      handleFilesUpdated({ fileIds: [id], updates }),
    );

    makeSocket("onFilesUpdated", handleFilesUpdated);

    makeSocket("onFileTagsUpdated", ({ addedTagIds, fileIds = [], removedTagIds }) => {
      stores.file.updateFileTags({ addedTagIds, fileIds, removedTagIds });
      stores.collection.editor.search.updateFileTags({ addedTagIds, fileIds, removedTagIds });
      stores.mediaProgram.editor.search.updateFileTags({ addedTagIds, fileIds, removedTagIds });

      for (const search of stores.dashboard.getCardSearches(FileSearch))
        search.updateFileTags({ addedTagIds, fileIds, removedTagIds });

      reloadVisibleTagChips(fileIds);

      if (view !== "carousel") {
        const changedTagIds = [...addedTagIds, ...removedTagIds];

        getActiveFileSearches().forEach((search) =>
          updateSearch(search, [
            ...(dateModifiedAffectsSearch(search) ? ["dateModified"] : []),
            ...(tagChangesAffectSearch(search, changedTagIds)
              ? ["tagIds", "tagIdsWithAncestors"]
              : []),
          ]),
        );
      }
    });

    makeSocket("onReloadFiles", () => {
      if (view !== "carousel")
        for (const search of getHomeFileSearches()) search.setHasChanges(true);
    });

    makeSocket("onTagCreated", (tag) => {
      getImportTagIndex(stores).add(tag);
      stores.tag.updateCategorySources([{ tagId: tag.id, updates: tag }]);
      markTagSearchesChanged();
    });

    makeSocket("onReloadTagCategories", () => {
      const manager = stores.tag.manager;

      if (stores.tag.hasCategoryDefs) logFailure(stores.tag.loadCategoryDefs());

      if (manager.isOpen && manager.tab === "categories")
        logFailure(manager.categorySearch.loadFiltered({ page: manager.categorySearch.page }));
    });

    makeSocket("onReloadTags", () => {
      getImportTagIndex(stores).clear();
      logFailure(stores.tag.loadCategorySources());
      markTagSearchesChanged();
    });

    makeSocket("onTagDeleted", ({ ids }) => {
      getImportTagIndex(stores).clear();
      logFailure(stores.tag.loadCategorySources());
      closeDeletedTagEditors(ids);
      removeFilterTagOptions(ids);
      replaceVisibleTags(ids);
      removeResults(stores.tag.manager.search, ids);

      for (const search of stores.dashboard.getCardSearches(TagSearch)) removeResults(search, ids);

      if (view !== "carousel")
        for (const search of getHomeFileSearches()) search.setHasChanges(true);
    });

    makeSocket("onTagMerged", async (args) => {
      getImportTagIndex(stores).clear();
      logFailure(stores.tag.loadCategorySources());
      handleMergedTagEditors(args);
      removeResults(stores.tag.manager.search, [args.oldTagId]);

      for (const search of stores.dashboard.getCardSearches(TagSearch))
        removeResults(search, [args.oldTagId]);

      const res = await stores.tag.listByIds({ ids: [args.newTagId] });
      if (!res.success) console.error(res.error);
      else if (res.data.length) {
        replaceMergedFilterTagOptions(res.data[0], args.oldTagId);
        replaceVisibleTags([args.oldTagId], res.data[0]);
      }
    });

    makeSocket("onTagUpdated", ({ id, updates }) => {
      getImportTagIndex(stores).update([{ tagId: id, updates }]);
      stores.tag.updateCategorySources([{ tagId: id, updates }]);

      if (stores.tag.manager.isOpen) updateTagResult(stores.tag.manager.search, id, updates);

      for (const search of stores.dashboard.getCardSearches(TagSearch))
        updateTagResult(search, id, updates);

      const tagUpdates = new Map<string, Partial<TagOption>>([[id, updates]]);

      updateFilterTagOptions(tagUpdates);
      updateVisibleTagData(tagUpdates);
      refreshOpenTagEditors([id]);
    });

    makeSocket("onTagsUpdated", ({ tags, withFileReload }) => {
      getImportTagIndex(stores).update(tags);
      stores.tag.updateCategorySources(tags);
      tags = tags.filter(
        ({ updates }) =>
          (withFileReload && !Object.keys(updates).length) ||
          Object.keys(updates).some((key) => !["ancestorIds", "descendantIds"].includes(key)),
      );

      if (!tags.length) return;

      const tagSearches = [
        ...(stores.tag.manager.isOpen ? [stores.tag.manager.search] : []),
        ...stores.dashboard.getCardSearches(TagSearch),
      ];

      for (const search of tagSearches) {
        for (const { tagId, updates } of tags) updateTagResult(search, tagId, updates);
      }

      const tagUpdates = new Map(tags.map(({ tagId, updates }) => [tagId, updates]));
      const tagIds = tags.map(({ tagId }) => tagId);

      updateFilterTagOptions(tagUpdates);
      updateVisibleTagData(tagUpdates);
      refreshOpenTagEditors(tagIds);

      if (withFileReload && view !== "carousel") {
        [
          ...getActiveFileSearches(),
          ...(stores.collection.manager.isOpen ? [stores.collection.manager.search] : []),
          ...stores.dashboard.getCardSearches(FileCollectionSearch),
          ...tagSearches,
        ].forEach((search) => search.setHasChanges(true));
      }
    });

    makeSocket("onBookDeleted", ({ ids }) => {
      const store = stores.book;

      if (ids.includes(store.reader.book?.id)) logFailure(store.reader.reloadBook());

      if (view !== "carousel") {
        if (store.editor.isOpen && ids.includes(store.editor.book?.id))
          store.editor.setIsOpen(false);

        removeResults(store.manager.books, ids);
        removeResults(store.editor.books, ids);

        for (const search of stores.dashboard.getCardSearches(BookSearch))
          removeResults(search, ids);

        store.manager.reloadGroups();
        store.editor.queueGroupReload();
      }
    });

    makeSocket("onBookUpdated", ({ id, updates }) => {
      const store = stores.book;
      const isRegrouped = ["authors", "coverFileId", "name", "series", "status"].some(
        (key) => key in updates,
      );

      if (store.reader.book?.id === id) {
        if (updates.fileIds && !updates.fileIds.includes(store.reader.fileId))
          logFailure(store.reader.reloadBook());
        else store.reader.updateBook(updates);
      }

      if (view !== "carousel") {
        if (store.manager.isOpen) updateBookResult(store.manager.books, id, updates);

        if (store.editor.isOpen) updateBookResult(store.editor.books, id, updates);

        for (const search of stores.dashboard.getCardSearches(BookSearch))
          updateBookResult(search, id, updates);

        if (store.editor.book?.id === id) logFailure(store.editor.updateBook(updates));

        if (isRegrouped) {
          store.manager.reloadGroups();
          store.editor.queueGroupReload();
        }
      }
    });

    if (view !== "carousel") {
      makeSocket("onBookCreated", () => {
        const store = stores.book;

        if (store.manager.isOpen) store.manager.books.setHasChanges(true);

        for (const search of stores.dashboard.getCardSearches(BookSearch))
          search.setHasChanges(true);

        store.manager.reloadGroups();
        store.editor.queueGroupReload();
      });

      makeSocket("onFileCollectionsDeleted", ({ ids }) => {
        const removedIds = new Set(ids);

        if (
          stores.collection.editor.isOpen &&
          ids.includes(stores.collection.editor.collection?.id)
        ) {
          stores.collection.editor.setIsOpen(false);
        }

        if (stores.collection.manager.isOpen) {
          removeResults(stores.collection.manager.search, ids);
          stores.collection.manager.setCurrentCollections(
            stores.collection.manager.currentCollections.filter(
              (collection) => !removedIds.has(collection.id),
            ),
          );
        }

        for (const search of stores.dashboard.getCardSearches(FileCollectionSearch))
          removeResults(search, ids);
      });

      makeSocket("onFileCollectionCreated", () => {
        if (stores.collection.manager.isOpen) stores.collection.manager.search.setHasChanges(true);

        for (const search of stores.dashboard.getCardSearches(FileCollectionSearch))
          search.setHasChanges(true);
      });

      makeSocket("onFileCollectionUpdated", async ({ id, updates }) => {
        const editor = stores.collection.editor;
        const manager = stores.collection.manager;

        if (manager.isOpen) {
          const collection = manager.search.getResult(id);
          const currentCollection = manager.currentCollections.find((c) => c.id === id);

          updateSearch(
            manager.search,
            Object.keys(updates).filter(
              (key) => !collection || !isDeepEqual(collection[key], updates[key]),
            ),
          );
          collection?.update(updates);
          currentCollection?.update(updates);

          if (updates.fileIdIndexes) logFailure(manager.search.loadFiles());

          if (updates.tagIds) {
            try {
              await reloadItemTags([collection, currentCollection].filter(Boolean));
            } catch (error) {
              console.error(error);
            }
          }
        }

        if (editor.isOpen && id === editor.collection?.id) {
          if (updates.fileIdIndexes) editor.syncCollectionFiles(updates.fileIdIndexes);

          editor.collection.update(updates);

          if (updates.tagIds) logFailure(editor.loadTags());
        }

        const cardCollections: FileCollection[] = [];

        for (const search of stores.dashboard.getCardSearches(FileCollectionSearch)) {
          const collection = search.getResult(id);

          updateSearch(
            search,
            Object.keys(updates).filter(
              (key) => !collection || !isDeepEqual(collection[key], updates[key]),
            ),
          );

          if (collection) {
            collection.update(updates);
            cardCollections.push(collection);

            if (updates.fileIdIndexes) logFailure(search.loadFiles());
          }
        }

        if (updates.tagIds && cardCollections.length) {
          try {
            await reloadItemTags(cardCollections);
          } catch (error) {
            console.error(error);
          }
        }
      });

      makeSocket("onImportBatchCompleted", ({ id }) => {
        for (const search of getHomeFileSearches()) search.setHasChanges(true);

        if (view === "home") {
          const store = stores.import.manager;

          if (store.activeBatch?.id === id) store.setActiveBatch(null);

          if (store.isOpen) logFailure(store.loadActiveBatch());

          if (!store.activeBatch) store.setActiveImports([]);

          if (!store.search.isCompleted) store.search._deleteResults([id]);

          store.search.setHasChanges(true);
        }
      });

      makeSocket("onImporterStatusUpdated", () => {
        logFailure(stores.import.manager.getImporterStatus());
      });

      makeSocket("onMediaProgramCreated", () => {
        if (stores.mediaProgram.manager.isOpen)
          stores.mediaProgram.manager.search.setHasChanges(true);

        if (stores.mediaProgram.rankings.isOpen)
          stores.mediaProgram.rankings.filter.setHasChanges(true);

        for (const search of stores.dashboard.getCardSearches(MediaProgramSearch))
          search.setHasChanges(true);
      });

      makeSocket("onMediaProgramDeleted", ({ ids }) => {
        const store = stores.mediaProgram;

        if (store.editor.isOpen && ids.includes(store.editor.program?.id))
          store.editor.setIsOpen(false);

        removeResults(store.manager.search, ids);
        removeResults(store.rankings.search, ids);
        store.rankings.removeRankedIds(ids);

        for (const search of stores.dashboard.getCardSearches(MediaProgramSearch))
          removeResults(search, ids);
      });

      makeSocket("onMediaProgramUpdated", async ({ id, updates }) => {
        const store = stores.mediaProgram;
        const keys = Object.keys(updates);
        const hasTagChanges = keys.includes("genreIds") || keys.includes("tagIds");
        const programs: MediaProgram[] = [];

        const updateResult = (search: MediaProgramSearch, filter = search) => {
          const program = search.getResult(id);

          updateSearch(
            filter,
            keys.filter((key) => !program || !isDeepEqual(program[key], updates[key])),
          );

          if (program) {
            program.update(updates);
            programs.push(program);
          }

          if (program && keys.includes("posterFileId")) logFailure(search.loadFiles());
        };

        if (store.manager.isOpen) updateResult(store.manager.search);

        if (store.rankings.isOpen) {
          updateResult(store.rankings.search, store.rankings.filter);

          if (keys.includes("rating"))
            logFailure(store.rankings.moveToRatingTier({ id, rating: updates.rating }));
        }

        for (const search of stores.dashboard.getCardSearches(MediaProgramSearch))
          updateResult(search);

        if (store.editor.isOpen && store.editor.program?.id === id) {
          store.editor.updateProgram(updates);
          programs.push(store.editor.program);

          if (keys.includes("seasons")) logFailure(store.editor.syncSeasons());
        }

        if (hasTagChanges) {
          try {
            await Promise.all(programs.map(loadProgramTags));
          } catch (error) {
            console.error(error);
          }
        }
      });

      makeSocket("onMusicAlbumCreated", () => {
        if (stores.music.manager.isOpen) stores.music.manager.albums.setHasChanges(true);

        if (stores.music.editor.isOpen) stores.music.editor.albumSearch.setHasChanges(true);

        for (const search of stores.dashboard.getCardSearches(MusicAlbumSearch))
          search.setHasChanges(true);
      });

      makeSocket("onMusicAlbumDeleted", ({ ids }) => {
        removeResults(stores.music.manager.albums, ids);
        removeResults(stores.music.editor.albumSearch, ids);
        closeDeletedMusicPage("album", ids);

        for (const search of stores.dashboard.getCardSearches(MusicAlbumSearch))
          removeResults(search, ids);
      });

      makeSocket("onMusicAlbumUpdated", ({ id, updates }) => {
        if (stores.music.manager.isOpen)
          updateMusicResult(stores.music.manager.albums, id, updates);

        if (stores.music.editor.isOpen)
          updateMusicResult(stores.music.editor.albumSearch, id, updates);

        for (const search of stores.dashboard.getCardSearches(MusicAlbumSearch))
          updateMusicResult(search, id, updates);

        updateMusicPage("album", id, updates);
      });

      makeSocket("onMusicArtistCreated", () => {
        if (stores.music.manager.isOpen) stores.music.manager.artists.setHasChanges(true);

        for (const search of stores.dashboard.getCardSearches(MusicArtistSearch))
          search.setHasChanges(true);
      });

      makeSocket("onMusicArtistDeleted", ({ ids }) => {
        removeResults(stores.music.manager.artists, ids);
        closeDeletedMusicPage("artist", ids);

        for (const search of stores.dashboard.getCardSearches(MusicArtistSearch))
          removeResults(search, ids);
      });

      makeSocket("onMusicArtistUpdated", ({ id, updates }) => {
        if (stores.music.manager.isOpen)
          updateMusicResult(stores.music.manager.artists, id, updates);

        for (const search of stores.dashboard.getCardSearches(MusicArtistSearch))
          updateMusicResult(search, id, updates);

        updateMusicPage("artist", id, updates);
      });

      makeSocket("onMusicPlaylistCreated", () => {
        if (stores.music.manager.isOpen) {
          stores.music.manager.playlists.setHasChanges(true);
          reloadMusicPlaylistNames();
        }

        for (const search of stores.dashboard.getCardSearches(MusicPlaylistSearch))
          search.setHasChanges(true);
      });

      makeSocket("onMusicPlaylistDeleted", ({ ids }) => {
        removeResults(stores.music.manager.playlists, ids);
        closeDeletedMusicPage("playlist", ids);

        if (stores.music.manager.isOpen) reloadMusicPlaylistNames();

        for (const search of stores.dashboard.getCardSearches(MusicPlaylistSearch))
          removeResults(search, ids);
      });

      makeSocket("onMusicPlaylistUpdated", ({ id, updates }) => {
        if (stores.music.manager.isOpen) {
          updateMusicResult(stores.music.manager.playlists, id, updates);

          if (updates.name !== undefined) reloadMusicPlaylistNames();
        }

        for (const search of stores.dashboard.getCardSearches(MusicPlaylistSearch))
          updateMusicResult(search, id, updates);

        updateMusicPage("playlist", id, updates);
      });

      makeSocket("onReloadFileCollections", () => {
        if (stores.collection.manager.isOpen) stores.collection.manager.search.setHasChanges(true);

        for (const search of stores.dashboard.getCardSearches(FileCollectionSearch))
          search.setHasChanges(true);
      });

      makeSocket("onSavedSearchDeleted", ({ ids }) =>
        stores.dashboard.markSavedSearchesChanged(ids),
      );

      makeSocket("onSavedSearchUpdated", ({ id }) =>
        stores.dashboard.markSavedSearchesChanged([id]),
      );
    }

    makeSocket("onFileTransformerStatusUpdated", async () => {
      const store = stores.file.videoTransformer;
      const wasTransforming = store.isTransforming;
      const status = await store.getTransformerStatus();

      if (!status.success) {
        console.error(status.error);
        return;
      }

      if (!status.data || !store.isOpen) return;

      if (wasTransforming && !store.isTransforming && !store.isUpdating) {
        await logFailure(
          store.loadActiveTransform({
            id: store.focusedTransformId ?? undefined,
            isBackground: true,
          }),
        );
      }

      await logFailure(store.loadQueueCount());
    });

    makeSocket("onFileTransformLoaded", (args) => {
      if (stores.file.videoTransformer.isOpen)
        stores.file.videoTransformer.receiveActiveTransform(args);
    });

    makeSocket("onFileTransformDeleted", ({ ids }) => {
      const store = stores.file.videoTransformer;

      if (!store.isOpen) return;

      const activeDeleted = ids.includes(store.activeTransform?.id);

      store.removeQueueFiles([], ids);

      if (activeDeleted) logFailure(store.loadActiveTransform({ isBackground: true }));

      logFailure(store.loadQueueCount());
      logFailure(store.loadSizeHistory());
    });

    makeSocket("onFileTransformUpdated", ({ id, updates }) => {
      const store = stores.file.videoTransformer;

      store.receiveTransformUpdate(id, updates);

      if (store.isOpen && ("isCompleted" in updates || "status" in updates))
        store.queueSizeHistoryRefresh();
    });

    makeSocket("onReloadFileTransforms", ({ reason }) => {
      const store = stores.file.videoTransformer;

      if (!store.isOpen || store.isUpdating) return;

      logFailure(store.loadQueueCount());

      if (reason !== "created" || !store.search.forcePages)
        logFailure(store.loadQueue({ isBackground: true }));
    });

    makeSocket("onReencodeCandidateProgress", ({ elapsed, lookupId, message }) => {
      const store = stores.file.videoTransformer;

      if (store.candidateLookupId === lookupId) store.setCandidateProgress({ elapsed, message });
    });

    makeSocket("onSimilarAudioProgress", ({ elapsed, lookupId, message, progress }) => {
      const store = stores.file.similarity;

      if (store.lookupId === lookupId) store.setProgress({ elapsed, message, progress });
    });

    if (view === "home") {
      makeSocket("onComfyJobCreated", (link) => {
        if (stores.comfy.library.jobs.some((job) => job.id === link.momoJobId))
          logFailure(stores.comfy.library.loadLinks([link.momoJobId]));
      });

      makeSocket("onComfyJobUpdated", ({ id, updates }) => {
        const library = stores.comfy.library;
        const link = Object.values(library.links).find((current) => current.id === id);
        if (!link) return;

        library.updateLink(id, updates);

        if (updates.inputs || updates.outputs) logFailure(library.loadLinks([link.momoJobId]));
      });

      makeSocket("onComfyPreview", stores.comfy.setPreview);

      makeSocket("onComfyStatusUpdated", stores.comfy.applyStatus);

      const getIsOtherBatch = (batchId?: string) => {
        const store = stores.import.manager;
        return !!batchId && !!store.activeBatch && store.activeBatch.id !== batchId;
      };

      makeSocket("onFileImportEnded", ({ filePath }) => {
        stores.import.manager.endActiveImport(filePath);
      });

      makeSocket("onFileImportProgress", ({ batchId, elapsed, filePath, message, progress }) => {
        if (!getIsOtherBatch(batchId))
          stores.import.manager.setActiveImportProgress(filePath, { elapsed, message, progress });
      });

      makeSocket("onFileImportUpdated", (update) => {
        const { batchId } = update;

        if (stores.import.manager.activeBatch?.id === batchId)
          stores.import.manager.activeBatch.updateImport(update);

        for (const batch of stores.import.manager.search.results) {
          if (batch.id === batchId) batch.updateImport(update);
        }
      });

      makeSocket("onFileImportStarted", ({ batchId, filePath }) => {
        if (!getIsOtherBatch(batchId)) stores.import.manager.startActiveImport(filePath);
      });

      makeSocket("onImportBatchLoaded", () => {
        if (stores.import.manager.isOpen) logFailure(stores.import.manager.loadActiveBatch());
      });

      makeSocket("onMomoDraftCounted", stores.comfy.editor.applyDraftCount);

      makeSocket("onMomoLibraryUpdated", stores.comfy.applyLibraryUpdate);

      makeSocket("onMomoMemoryUpdated", stores.comfy.applyMemory);

      makeSocket("onMomoQueueUpdated", stores.comfy.applyQueueUpdate);

      makeSocket("onMomoSafetyUpdated", (safety) => stores.comfy.applyState({ safety }));

      makeSocket("onReloadImportBatches", () => {
        if (stores.import.manager.isOpen) stores.import.manager.search.setHasChanges(true);
      });

      makeSocket("onRepairProgress", (args) => {
        const store = stores.home.settings.repair;
        if (args.repairId !== store.repairId) return;

        const colorsByStatus: Record<typeof args.status, CssColor> = {
          cancelled: colors.custom.orange,
          error: colors.custom.red,
          info: undefined,
          progress: colors.custom.lightBlue,
          success: colors.custom.green,
        };

        store.log(
          `[${args.status.toUpperCase()}] ${args.message}`,
          colorsByStatus[args.status],
          args.status === "progress" &&
            (args.message.startsWith("Tag repair:") ||
              args.message.startsWith("Storage scan:") ||
              args.message.startsWith("Previous checksums:") ||
              args.message.startsWith("Audio analysis:") ||
              args.message.startsWith("Codec inspection:")),
        );
      });
    }
  };

  useEffect(() => {
    if (!enabled) return;

    setupSockets();
    socket.on("connected", () => {
      getImportTagIndex(stores).clear();
      logFailure(stores.tag.loadCategorySources());
      logFailure(stores.file.loadFileLocks());
      logFailure(stores.home.loadJobs());
    });
    getImportTagIndex(stores).clear();

    if (socket.isConnected()) {
      logFailure(stores.tag.loadCategorySources());
      logFailure(stores.file.loadFileLocks());
      logFailure(stores.home.loadJobs());
    }

    return () => socket.disconnect();
  }, [enabled]);
};
