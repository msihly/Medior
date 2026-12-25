import { KeyboardEvent, useEffect, useRef } from "react";
import {
  BookCard,
  BookContextMenu,
  CenteredText,
  Chip,
  Comp,
  DASHBOARD_HOVER_ONLY_CLASS,
  DashboardCard,
  FileBase,
  FileCard,
  FileCollection,
  FileCollectionContextMenu,
  getBookStatusChipProps,
  IconButton,
  LoadingOverlay,
  MediaProgramCard,
  MediaProgramContextMenu,
  MusicAlbumCard,
  MusicAlbumContextMenu,
  MusicArtistCard,
  MusicArtistContextMenu,
  MusicPlaylistCard,
  MusicPlaylistContextMenu,
  MusicTrackCard,
  MusicTrackRow,
  Pagination,
  TagCard,
  TagContextMenu,
  Text,
  TooltipWrapper,
  View,
  WatchStatusChip,
} from "medior/components";
import { openSearchCarousel } from "medior/components/files/hooks";
import {
  BookSearch,
  DashboardSearch,
  FileCollectionSearch,
  FileSearch,
  getSourceKey,
  MediaProgramSearch,
  MusicAlbumSearch,
  MusicArtistSearch,
  MusicPlaylistSearch,
  MusicTrackSearch,
  RootStore,
  TagSearch,
  useStores,
} from "medior/store";
import { colors, navigateSelection, toast } from "medior/utils/client";
import {
  DashboardCardDef,
  DashboardSearchType,
  DashboardSource,
  DEFAULT_DASHBOARD_PAGE_SIZE,
  Fmt,
  getCountLabel,
  getFileNavHotkeys,
  getItemNavHotkeys,
  getNavHotkeyKey,
  Hotkeys,
} from "medior/utils/common";
import { useHotkeys } from "medior/views";
import { CardControls, DashboardCardContentProps } from "./card-parts";
import { useCardActions, useCardInView } from "./hooks";
import { ResultItem } from "./search-card/result-item";
import { SearchCarousel } from "./search-card/search-carousel";
import { SearchGroupHeading } from "./search-card/search-group-heading";
import { SearchListRow } from "./search-card/search-list-row";
import { CARD_SIZE_WIDTHS, SearchResults } from "./search-card/search-results";

const DEFAULT_CAROUSEL_SECONDS = 6;

const getFileCardHeight = (width: string) => `calc(${width} * 220 / 192)`;

const FILE_CARD_HEIGHT = getFileCardHeight("100cqw");
const POSTER_CARD_HEIGHT = "calc(100cqw * 3 / 2)";
const TAG_CARD_HEIGHT = "100cqw";

const addUnseenId = (seenIds: Set<string>, id: string) => {
  if (seenIds.has(id)) return false;

  seenIds.add(id);

  return true;
};

const getNavHotkeys = (hotkeys: Hotkeys, searchType: DashboardSearchType) => {
  if (searchType === "Book") return getItemNavHotkeys(hotkeys.books);
  else if (searchType === "File") return getFileNavHotkeys(hotkeys.home);
  else if (searchType === "FileCollection") return getItemNavHotkeys(hotkeys.collectionManager);
  else if (searchType === "MediaProgram") return getItemNavHotkeys(hotkeys.mediaPrograms);
  else if (searchType === "Tag") return getItemNavHotkeys(hotkeys.tagManager);
  else return getItemNavHotkeys(hotkeys.music);
};

const getResultItems = (
  stores: RootStore,
  card: DashboardCardDef,
  searchType: DashboardSearchType,
  search: DashboardSearch,
): ResultItem[] => {
  const isCarousel = card.display === "carousel";

  if (searchType === "Book") {
    const bookSearch = search as BookSearch;

    return bookSearch.results.map((book) => {
      const cover = bookSearch.files.get(book.coverFileId);

      const open = async () => {
        const res = await stores.book.editor.open({ id: book.id, kind: "book" });
        if (!res.success) toast.error(res.error);
      };

      return {
        card: (
          <BookCard
            book={book}
            height={isCarousel ? undefined : POSTER_CARD_HEIGHT}
            search={bookSearch}
          />
        ),
        id: book.id,
        row: (
          <BookContextMenu book={book} onOpen={open} search={bookSearch}>
            <SearchListRow
              id={book.id}
              image={{ fileId: cover?.id, thumb: cover?.thumb }}
              label={book.name}
              search={bookSearch}
              onOpen={open}
              figures={
                <FileBase.Chip
                  {...getBookStatusChipProps(book)}
                  color={colors.custom.white}
                  size="small"
                  minWidth="6rem"
                />
              }
            />
          </BookContextMenu>
        ),
        searchType,
      };
    });
  } else if (searchType === "File") {
    const fileSearch = search as FileSearch;

    return fileSearch.results.map((file) => ({
      card: (
        <FileCard file={file} store={fileSearch} height={isCarousel ? "100%" : FILE_CARD_HEIGHT} />
      ),
      id: file.id,
      row: (
        <FileBase.ContextMenu file={file} store={fileSearch}>
          <SearchListRow
            id={file.id}
            image={{ fileId: file.id, thumb: file.thumb }}
            label={file.originalName || file.path}
            search={fileSearch}
            onOpen={() => openSearchCarousel(file, fileSearch)}
            figures={
              <>
                <FileBase.RatingChip rating={file.rating} size="small" minWidth="3rem" />

                <FileBase.ExtAndIcons file={file} size="small" minWidth="6rem" />

                <FileBase.Duration file={file} size="small" minWidth="5rem" />
              </>
            }
          />
        </FileBase.ContextMenu>
      ),
      searchType,
    }));
  } else if (searchType === "FileCollection") {
    const collectionSearch = search as FileCollectionSearch;
    const previewWidth = isCarousel ? undefined : CARD_SIZE_WIDTHS[card.cardSize ?? "medium"];

    return collectionSearch.results.map((collection) => {
      const preview = collectionSearch.files.get(collection.previewIds[0]);

      const open = async () => {
        stores.collection.editor.setIsOpen(true);

        const res = await stores.collection.editor.loadCollection(collection.id);
        if (!res.success) toast.error(res.error);
      };

      return {
        card: (
          <FileCollection
            collection={collection}
            previewHeight={previewWidth && getFileCardHeight(previewWidth)}
            previewWidth={previewWidth}
            search={collectionSearch}
          />
        ),
        id: collection.id,
        row: (
          <FileCollectionContextMenu collection={collection}>
            <SearchListRow
              id={collection.id}
              image={{ fileId: preview?.id, thumb: preview?.thumb }}
              label={collection.title}
              search={collectionSearch}
              onOpen={open}
              figures={
                <>
                  <Chip
                    label={getCountLabel(collection.fileCount, "file")}
                    height="1.5em"
                    width="6rem"
                  />

                  <Chip label={Fmt.bytes(collection.size ?? 0)} height="1.5em" width="6rem" />
                </>
              }
            />
          </FileCollectionContextMenu>
        ),
        searchType,
      };
    });
  } else if (searchType === "MediaProgram") {
    const programSearch = search as MediaProgramSearch;

    return programSearch.results.map((program) => {
      const poster = programSearch.files.get(program.posterFileId);
      const image = program.meta?.posterPath
        ? { thumb: { path: program.meta.posterPath } }
        : { fileId: poster?.id, thumb: poster?.thumb };

      const open = async () => {
        stores.mediaProgram.editor.setIsOpen(true);

        const res = await stores.mediaProgram.editor.loadProgram(program.id);
        if (!res.success) toast.error(res.error);
      };

      return {
        card: (
          <MediaProgramCard
            height={isCarousel ? undefined : POSTER_CARD_HEIGHT}
            landscape={isCarousel && card.withLandscapeArt}
            program={program}
            search={programSearch}
          />
        ),
        id: program.id,
        row: (
          <MediaProgramContextMenu program={program} search={programSearch} onOpen={open}>
            <SearchListRow
              id={program.id}
              image={image}
              label={program.name}
              search={programSearch}
              onOpen={open}
              figures={
                <>
                  <FileBase.RatingChip rating={program.rating} size="small" minWidth="3rem" />

                  <WatchStatusChip
                    size="small"
                    minWidth="6rem"
                    isRewatching={program.isRewatching}
                    total={program.episodeCounts.total}
                    watched={program.episodeCounts.watched}
                    watchStatus={program.watchStatus}
                  />
                </>
              }
            />
          </MediaProgramContextMenu>
        ),
        searchType,
      };
    });
  } else if (searchType === "Tag") {
    const tagSearch = search as TagSearch;

    return tagSearch.results.map((tag) => {
      const open = async () => {
        stores.tag.editor.setIsOpen(true);

        const res = await stores.tag.editor.loadTag({ id: tag.id });
        if (!res.success) toast.error(res.error);
      };

      return {
        card: (
          <TagCard height={isCarousel ? undefined : TAG_CARD_HEIGHT} tag={tag} search={tagSearch} />
        ),
        id: tag.id,
        row: (
          <TagContextMenu tag={tag} onEdit={open}>
            <SearchListRow
              id={tag.id}
              image={{ thumb: tag.thumb }}
              label={tag.label}
              search={tagSearch}
              onOpen={open}
              figures={
                <>
                  <FileBase.RatingChip rating={tag.rating} size="small" minWidth="3rem" />

                  <Chip label={getCountLabel(tag.count, "file")} minWidth="6rem" />
                </>
              }
            />
          </TagContextMenu>
        ),
        searchType,
      };
    });
  } else if (searchType === "MusicTrack") {
    const trackSearch = search as MusicTrackSearch;

    const play = async (fileId: string) => {
      const res = await trackSearch.playTrack(fileId);
      if (!res.success) toast.error(res.error);
    };

    return trackSearch.results.map((file, index) => ({
      card: (
        <MusicTrackCard
          carouselFileIds={trackSearch.carouselFileIds}
          file={file}
          height={isCarousel ? undefined : FILE_CARD_HEIGHT}
          onPlay={play}
          search={trackSearch}
        />
      ),
      id: file.id,
      row: (
        <MusicTrackRow
          carouselFileIds={trackSearch.carouselFileIds}
          file={file}
          number={(trackSearch.page - 1) * trackSearch.pageSize + index + 1}
          onPlay={play}
          search={trackSearch}
        />
      ),
      searchType,
    }));
  } else {
    const kind =
      searchType === "MusicAlbum" ? "album" : searchType === "MusicArtist" ? "artist" : "playlist";
    const musicSearch = search as MusicAlbumSearch | MusicArtistSearch | MusicPlaylistSearch;
    const height = isCarousel ? undefined : FILE_CARD_HEIGHT;

    return musicSearch.results.map((item) => {
      const cover = musicSearch.files.get(item.coverFileId);

      const open = async () => {
        const res = await stores.music.editor.open({ id: item.id, kind });
        if (!res.success) toast.error(res.error);
      };

      const row = (
        <SearchListRow
          id={item.id}
          image={{ fileId: cover?.id, thumb: cover?.thumb }}
          label={item.name}
          search={musicSearch}
          onOpen={open}
          figures={<Chip label={getCountLabel(item.fileCount, "Track")} minWidth="6rem" />}
        />
      );

      return {
        card:
          kind === "album" ? (
            <MusicAlbumCard album={item} height={height} search={musicSearch as MusicAlbumSearch} />
          ) : kind === "artist" ? (
            <MusicArtistCard
              artist={item}
              height={height}
              search={musicSearch as MusicArtistSearch}
            />
          ) : (
            <MusicPlaylistCard
              height={height}
              playlist={item}
              search={musicSearch as MusicPlaylistSearch}
            />
          ),
        id: item.id,
        row:
          kind === "album" ? (
            <MusicAlbumContextMenu album={item} onOpen={open}>
              {row}
            </MusicAlbumContextMenu>
          ) : kind === "artist" ? (
            <MusicArtistContextMenu artist={item} onOpen={open}>
              {row}
            </MusicArtistContextMenu>
          ) : (
            <MusicPlaylistContextMenu playlist={item} onOpen={open}>
              {row}
            </MusicPlaylistContextMenu>
          ),
        searchType,
      };
    });
  }
};

export const SearchCard = Comp(({ card }: DashboardCardContentProps) => {
  const stores = useStores();
  const store = stores.dashboard;

  const cardRef = useRef<HTMLDivElement>(null);
  const loadedKey = useRef<string>(null);
  const resultsElements = useRef(new Map<string, HTMLDivElement>());
  const resultsRef = useRef<HTMLDivElement>(null);

  const isInView = useCardInView(cardRef);

  const { handleConfigure } = useCardActions(card);

  const pageSize = card.pageSize ?? DEFAULT_DASHBOARD_PAGE_SIZE;
  const withCount = card.withCount ?? true;
  const withPagination = withCount && (card.withPagination ?? true);
  const loadKey = JSON.stringify([card.sources ?? [], pageSize, withCount, withPagination]);
  const searches = (card.sources ?? [])
    .map((source) => {
      const key = getSourceKey(card.id, source);

      return { info: store.cardSearchInfo[key], key, search: store.cardSearches[key], source };
    })
    .filter(({ search }) => !!search);
  const isGrouped = searches.length > 1;
  const isLoading = searches.some(({ search }) => search.isLoading);
  const hasChanges = searches.some(({ search }) => search.hasChanges);
  const fileSearches = searches
    .map(({ search }) => search)
    .filter((search): search is FileSearch => search instanceof FileSearch);
  const hotkeySearch = fileSearches.find((search) => search.selectedIds.length) ?? fileSearches[0];
  const seenIds = new Set<string>();
  const groups = searches.map(({ info, key, search, source }) => ({
    count: info?.count ?? null,
    error: info?.error ?? "",
    items: info?.error
      ? []
      : getResultItems(stores, card, source.searchType, search).filter((item) =>
          addUnseenId(seenIds, item.id),
        ),
    key,
    label: info?.label ?? "",
    source,
  }));
  const items = groups.flatMap((group) => group.items);
  const errors = groups.map(({ error }) => error).filter(Boolean);
  const hasCount = groups.length > 0 && groups.every(({ count }) => count !== null);
  const totalCount = groups.reduce((sum, { count }) => sum + (count ?? 0), 0);
  const pagedSearch = searches.find(({ info }) => !info?.error)?.search;
  const page = pagedSearch?.page ?? 1;
  const pageCount = Math.max(1, ...groups.map(({ count }) => Math.ceil((count ?? 0) / pageSize)));

  const { handleKeyPress } = useHotkeys({ search: hotkeySearch, view: "home" });

  const loadResults = async () => {
    loadedKey.current = loadKey;

    const res = await store.loadCardResults(card.id);
    if (!res.success) toast.error(res.error);
  };

  useEffect(() => {
    if (isInView && (loadedKey.current !== loadKey || hasChanges)) loadResults();
  }, [isInView, loadKey]);

  useEffect(() => {
    store.setCardInView({ cardId: card.id, isInView });

    return () => {
      store.setCardInView({ cardId: card.id, isInView: false });
    };
  }, [isInView]);

  const getNavGrids = () => {
    const navSeenIds = new Set<string>();

    return searches.map(({ info, key, search }) => ({
      element: resultsElements.current.get(key),
      ids: info?.error
        ? []
        : search.results.map(({ id }) => id).filter((id) => addUnseenId(navSeenIds, id)),
      store: search,
    }));
  };

  const getPaging = () => ({
    onPageChange: handlePageChange,
    page: pagedSearch?.page ?? 1,
    pageCount: withPagination ? pageCount : 1,
  });

  const getResultsRef = (key: string) => (element: HTMLDivElement) => {
    resultsElements.current.set(key, element);
  };

  const handleOpenSource = async (source: DashboardSource) => {
    const res = await store.openSavedSearch(source);
    if (!res.success) toast.error(res.error);
  };

  const handleOpen = () => handleOpenSource(card.sources[0]);

  const handlePageChange = async (nextPage: number) => {
    const res = await store.loadCardPage({ cardId: card.id, page: nextPage });
    if (!res.success) toast.error(res.error);
    else resultsRef.current?.scrollTo({ behavior: "instant", top: 0 });

    return res.success;
  };

  const handleResultsKeyDown = (event: KeyboardEvent) => {
    const hotkeys = stores.home.settings.hotkeys;
    const selected = searches.find(({ search }) => search.selectedIds.length);

    const isNavKey =
      !!selected &&
      navigateSelection(event, {
        getGrids: getNavGrids,
        getPaging,
        hotkeys: getNavHotkeys(hotkeys, selected.source.searchType),
      });
    const isFileNavKey = getNavHotkeyKey(event, getFileNavHotkeys(hotkeys.home)) !== null;

    if (!isNavKey && !isFileNavKey && fileSearches.length) handleKeyPress(event);
  };

  return (
    <DashboardCard
      ref={cardRef}
      title={card.title}
      padding={{ all: "0.3rem" }}
      headerLeftNode={
        searches.length === 1 && (
          <IconButton
            name="OpenInNew"
            tooltip="Open in Its View"
            onClick={handleOpen}
            className={DASHBOARD_HOVER_ONLY_CLASS}
          />
        )
      }
      headerRightNode={
        <CardControls onConfigure={handleConfigure}>
          {hasCount && (
            <TooltipWrapper tooltip="Results">
              <Chip label={Fmt.commas(totalCount)} />
            </TooltipWrapper>
          )}

          <IconButton
            name="Refresh"
            tooltip="Refresh"
            iconProps={{ color: hasChanges ? colors.custom.purple : undefined }}
            onClick={loadResults}
          />
        </CardControls>
      }
    >
      <LoadingOverlay isLoading={isLoading} />

      {card.display === "carousel" ? (
        <>
          {items.length ? (
            <SearchCarousel
              isInView={isInView}
              items={items}
              landscape={card.withLandscapeArt}
              page={page}
              pageCount={withPagination ? pageCount : 1}
              seconds={card.carouselSeconds ?? DEFAULT_CAROUSEL_SECONDS}
              onPageChange={handlePageChange}
            />
          ) : (
            !isLoading && (
              <CenteredText
                text={errors.join(" ") || "No results"}
                color={errors.length ? colors.custom.red : undefined}
              />
            )
          )}

          {items.length > 0 && errors.length > 0 && (
            <Text color={colors.custom.red} fontSize="0.8em" whiteSpace="normal">
              {errors.join(" ")}
            </Text>
          )}
        </>
      ) : (
        <View
          ref={resultsRef}
          column
          flex={1}
          minHeight={0}
          overflow="hidden auto"
          spacing="0.5rem"
          tabIndex={1}
          onKeyDown={handleResultsKeyDown}
        >
          {!isGrouped ? (
            groups[0]?.error ? (
              <CenteredText text={groups[0].error} color={colors.custom.red} />
            ) : !items.length ? (
              !isLoading && <CenteredText text="No results" />
            ) : (
              <SearchResults
                ref={getResultsRef(groups[0].key)}
                cardSize={card.cardSize}
                display={card.display}
                items={items}
              />
            )
          ) : (
            groups.map((group) => (
              <View key={group.key} column spacing="0.3rem">
                <SearchGroupHeading
                  count={group.count}
                  label={group.label}
                  source={group.source}
                  onOpen={handleOpenSource}
                />

                {group.error ? (
                  <Text color={colors.custom.red} fontSize="0.85em" whiteSpace="normal">
                    {group.error}
                  </Text>
                ) : !group.items.length ? (
                  !isLoading && (
                    <Text preset="sub-text" fontSize="0.85em">
                      {"No results"}
                    </Text>
                  )
                ) : (
                  <SearchResults
                    ref={getResultsRef(group.key)}
                    cardSize={card.cardSize}
                    display={card.display}
                    items={group.items}
                  />
                )}
              </View>
            ))
          )}
        </View>
      )}

      {card.display !== "carousel" && withPagination && pageCount > 1 && (
        <Pagination inline count={pageCount} page={page} onChange={handlePageChange} />
      )}
    </DashboardCard>
  );
});
