import { useEffect, useRef } from "react";
import {
  CenteredText,
  Chip,
  Comp,
  DashboardCard,
  FileBase,
  FileCard,
  FileCollection,
  FileCollectionContextMenu,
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
  DashboardSearch,
  FileCollectionSearch,
  FileSearch,
  getSourceKey,
  MediaProgramSearch,
  MusicAlbumSearch,
  MusicArtistSearch,
  MusicPlaylistSearch,
  RootStore,
  TagSearch,
  useStores,
} from "medior/store";
import { colors, toast } from "medior/utils/client";
import {
  DashboardSearchType,
  DashboardSource,
  DEFAULT_DASHBOARD_PAGE_SIZE,
  Fmt,
  getCountLabel,
} from "medior/utils/common";
import { useHotkeys } from "medior/views";
import { CardControls, DashboardCardContentProps } from "./card-parts";
import { useCardActions, useCardInView } from "./hooks";
import { ResultItem } from "./search-card/result-item";
import { SearchCarousel } from "./search-card/search-carousel";
import { SearchGroupHeading } from "./search-card/search-group-heading";
import { SearchListRow } from "./search-card/search-list-row";
import { SearchResults } from "./search-card/search-results";

const DEFAULT_CAROUSEL_SECONDS = 6;

const FILE_CARD_HEIGHT = "calc(100cqw * 220 / 192)";

const getResultItems = (
  stores: RootStore,
  searchType: DashboardSearchType,
  search: DashboardSearch,
): ResultItem[] => {
  if (searchType === "File") {
    const fileSearch = search as FileSearch;

    return fileSearch.results.map((file) => {
      const image = { fileId: file.id, thumb: file.thumb };
      const label = file.originalName || file.path;
      const open = () => openSearchCarousel(file, fileSearch);

      return {
        card: <FileCard file={file} store={fileSearch} height={FILE_CARD_HEIGHT} />,
        id: file.id,
        image,
        label,
        open,
        row: (
          <FileBase.ContextMenu file={file} store={fileSearch}>
            <SearchListRow
              id={file.id}
              image={image}
              label={label}
              search={fileSearch}
              onOpen={open}
              figures={
                <>
                  <FileBase.RatingChip rating={file.rating} size="small" />

                  <FileBase.ExtAndIcons file={file} size="small" />

                  <FileBase.Duration file={file} size="small" />
                </>
              }
            />
          </FileBase.ContextMenu>
        ),
        searchType,
      };
    });
  } else if (searchType === "FileCollection") {
    const collectionSearch = search as FileCollectionSearch;

    return collectionSearch.results.map((collection) => {
      const preview = collectionSearch.files.get(collection.previewIds[0]);
      const image = { fileId: preview?.id, thumb: preview?.thumb };

      const open = async () => {
        stores.collection.editor.setIsOpen(true);

        const res = await stores.collection.editor.loadCollection(collection.id);
        if (!res.success) toast.error(res.error);
      };

      return {
        card: <FileCollection collection={collection} search={collectionSearch} />,
        id: collection.id,
        image,
        label: collection.title,
        open,
        row: (
          <FileCollectionContextMenu collection={collection}>
            <SearchListRow
              id={collection.id}
              image={image}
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
        card: <MediaProgramCard program={program} search={programSearch} />,
        id: program.id,
        image,
        label: program.name,
        open,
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
                  <FileBase.RatingChip rating={program.rating} size="small" />

                  <WatchStatusChip
                    size="small"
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
      const image = { thumb: tag.thumb };

      const open = async () => {
        stores.tag.editor.setIsOpen(true);

        const res = await stores.tag.editor.loadTag({ id: tag.id });
        if (!res.success) toast.error(res.error);
      };

      return {
        card: <TagCard tag={tag} search={tagSearch} />,
        id: tag.id,
        image,
        label: tag.label,
        open,
        row: (
          <TagContextMenu tag={tag} onEdit={open}>
            <SearchListRow
              id={tag.id}
              image={image}
              label={tag.label}
              search={tagSearch}
              onOpen={open}
              figures={
                <>
                  <FileBase.RatingChip rating={tag.rating} size="small" />

                  <Chip label={getCountLabel(tag.count, "file")} />
                </>
              }
            />
          </TagContextMenu>
        ),
        searchType,
      };
    });
  } else {
    const kind =
      searchType === "MusicAlbum" ? "album" : searchType === "MusicArtist" ? "artist" : "playlist";
    const musicSearch = search as MusicAlbumSearch | MusicArtistSearch | MusicPlaylistSearch;

    return musicSearch.results.map((item) => {
      const cover = musicSearch.files.get(item.coverFileId);
      const image = { fileId: cover?.id, thumb: cover?.thumb };

      const open = async () => {
        const res = await stores.music.editor.open({ id: item.id, kind });
        if (!res.success) toast.error(res.error);
      };

      const row = (
        <SearchListRow
          id={item.id}
          image={image}
          label={item.name}
          search={musicSearch}
          onOpen={open}
          figures={<Chip label={getCountLabel(item.fileCount, "Track")} />}
        />
      );

      return {
        card:
          kind === "album" ? (
            <MusicAlbumCard album={item} search={musicSearch as MusicAlbumSearch} />
          ) : kind === "artist" ? (
            <MusicArtistCard artist={item} search={musicSearch as MusicArtistSearch} />
          ) : (
            <MusicPlaylistCard playlist={item} search={musicSearch as MusicPlaylistSearch} />
          ),
        id: item.id,
        image,
        label: item.name,
        open,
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
  const resultsRef = useRef<HTMLDivElement>(null);

  const isInView = useCardInView(cardRef);

  const { handleConfigure, handleRemove } = useCardActions(card);

  const pageSize = card.pageSize ?? DEFAULT_DASHBOARD_PAGE_SIZE;
  const loadKey = JSON.stringify([card.sources ?? [], pageSize]);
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
      : getResultItems(stores, source.searchType, search).filter((item) => {
          if (seenIds.has(item.id)) return false;

          seenIds.add(item.id);

          return true;
        }),
    key,
    label: info?.label ?? "",
    source,
  }));
  const items = groups.flatMap((group) => group.items);
  const errors = groups.map(({ error }) => error).filter(Boolean);
  const hasCount = groups.length > 0 && groups.every(({ count }) => count !== null);
  const totalCount = groups.reduce((sum, { count }) => sum + (count ?? 0), 0);
  const page = searches.find(({ info }) => !info?.error)?.search.page ?? 1;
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

  const handleOpenSource = async (source: DashboardSource) => {
    const res = await store.openSavedSearch(source);
    if (!res.success) toast.error(res.error);
  };

  const handleOpen = () => handleOpenSource(card.sources[0]);

  const handlePageChange = async (nextPage: number) => {
    const res = await store.loadCardPage({ cardId: card.id, page: nextPage });
    if (!res.success) toast.error(res.error);
    else resultsRef.current?.scrollTo({ behavior: "instant", top: 0 });
  };

  return (
    <DashboardCard
      ref={cardRef}
      title={card.title}
      onRemove={handleRemove}
      padding={{ all: "0.3rem" }}
      headerRightNode={
        <CardControls
          onConfigure={handleConfigure}
          onOpen={searches.length === 1 ? handleOpen : undefined}
          openTooltip="Open in Its View"
        >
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
              items={items}
              seconds={card.carouselSeconds ?? DEFAULT_CAROUSEL_SECONDS}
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
          tabIndex={fileSearches.length ? 1 : undefined}
          onKeyDown={fileSearches.length ? handleKeyPress : undefined}
        >
          {!isGrouped ? (
            groups[0]?.error ? (
              <CenteredText text={groups[0].error} color={colors.custom.red} />
            ) : !items.length ? (
              !isLoading && <CenteredText text="No results" />
            ) : (
              <SearchResults cardSize={card.cardSize} display={card.display} items={items} />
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

      {card.display !== "carousel" && pageCount > 1 && (
        <Pagination inline count={pageCount} page={page} onChange={handlePageChange} />
      )}
    </DashboardCard>
  );
});
