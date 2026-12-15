import { dialog } from "@electron/remote";
import { useEffect, useRef } from "react";
import {
  Button,
  Card,
  CardGrid,
  CenteredText,
  Chip,
  Comp,
  FileActions,
  IconName,
  LoadingOverlay,
  Modal,
  MultiActionButton,
  MusicAlbumCard,
  MusicArtistCard,
  MusicFilterMenu,
  MusicPlayerBar,
  MusicPlaylistCard,
  MusicTrackCard,
  MusicTrackFilterMenu,
  MusicTrackRow,
  Pagination,
  SEARCH_HEADER_PROPS,
  SearchLoadingOverlay,
  SelectionButtons,
  TabButton,
  UniformList,
  useSelectionHotkeys,
  View,
} from "medior/components";
import { MusicManagerTab, MusicTrackSearch, useStores } from "medior/store";
import { colors, CssColor, makeClasses, toast } from "medior/utils/client";
import { Fmt } from "medior/utils/common";

const TABS: { icon: IconName; label: string; value: MusicManagerTab }[] = [
  { icon: "MusicNote", label: "Tracks", value: "tracks" },
  { icon: "Person", label: "Artists", value: "artists" },
  { icon: "Album", label: "Albums", value: "albums" },
  { icon: "QueueMusic", label: "Playlists", value: "playlists" },
];

export const MusicManager = Comp(() => {
  const stores = useStores();
  const store = stores.music.manager;

  const cardsRef = useRef<HTMLDivElement>(null);

  const search = store.search;
  const hasSelection = search.selectedIds.length > 0;
  const isPlaylists = store.tab === "playlists";
  const page = search.page;
  const pageCount = search.pageCount;
  const theme = stores.music.player.coverTheme;

  const { css } = useClasses({ background: theme?.background });

  const handleKeyPress = useSelectionHotkeys({
    hotkeyGroup: "music",
    itemLabel: store.tab,
    rate:
      store.tab === "tracks"
        ? (id, rating) => stores.file.setFileRating({ fileIds: [id], rating })
        : undefined,
    search,
  });

  useEffect(() => {
    handlePageChange(page);
  }, [store.tab]);

  useEffect(() => {
    cardsRef.current?.scrollTo({ behavior: "instant", top: 0 });
  }, [page, pageCount, store.tab]);

  const handleCreate = async () => {
    store.setIsLoading(true);

    try {
      const res = await stores.music.createPlaylist({ name: "Untitled Playlist" });
      if (!res.success) throw new Error(res.error);

      const opened = await stores.music.editor.open({ id: res.data.id, kind: "playlist" });
      if (!opened.success) throw new Error(opened.error);
    } catch (error) {
      toast.error(error);
    } finally {
      store.setIsLoading(false);
    }
  };

  const handleDelete = () => stores.music.setIdsForConfirmDelete([...search.selectedIds]);

  const handleFullPageLoad = async () => {
    const res = await search.loadFiltered({ toLastPage: true });
    if (!res.success) toast.error(res.error);
  };

  const handleImport = async () => {
    const res = await dialog.showOpenDialog({
      filters: [{ extensions: ["m3u", "m3u8"], name: "Playlists" }],
      properties: ["openFile", "multiSelections"],
    });
    if (res.canceled || !res.filePaths.length) return;

    store.setIsLoading(true);
    const imported = await stores.music.importPlaylists(res.filePaths);
    store.setIsLoading(false);

    if (!imported.success) toast.error(imported.error);
  };

  const handlePageChange = async (page: number) => {
    const res = await search.loadFiltered({ page });
    if (!res.success) toast.error(res.error);
  };

  const handlePlayTrack = async (fileId: string) => {
    const ids = await store.tracks.listTrackIds();
    if (!ids.success) toast.error(ids.error);
    else {
      const res = await stores.music.play({ fileId, fileIds: ids.data });
      if (!res.success) toast.error(res.error);
    }
  };

  return (
    <View column flex={1} minHeight={0} overflow="hidden" className={css.root}>
      <LoadingOverlay isLoading={store.isLoading} />

      <Modal.Content dividers={false} overflow="hidden" padding={{ all: 0 }}>
        <Card
          flex={1}
          height="100%"
          overflow="hidden"
          padding={{ all: 0 }}
          bgColor={theme?.background ?? colors.background}
          headerProps={
            theme ? { ...SEARCH_HEADER_PROPS, bgColor: theme.header } : SEARCH_HEADER_PROPS
          }
          header={
            <UniformList row flex={1} justify="space-between">
              <View row align="center" spacing="0.5rem">
                {search instanceof MusicTrackSearch ? (
                  <MusicTrackFilterMenu store={search} />
                ) : (
                  <MusicFilterMenu store={search} />
                )}

                {hasSelection && (
                  <Chip
                    label={`${Fmt.commas(search.selectedIds.length)} Selected`}
                    width="8.5rem"
                  />
                )}
              </View>

              <View row justify="center" align="center" spacing="0.5rem">
                {TABS.map((tab) => (
                  <TabButton
                    key={tab.value}
                    text={tab.label}
                    icon={tab.icon}
                    onClick={() => store.setTab(tab.value)}
                    isActive={tab.value === store.tab}
                  />
                ))}
              </View>

              <View row justify="flex-end">
                {isPlaylists && (
                  <MultiActionButton
                    name="Delete"
                    tooltip="Delete"
                    iconProps={{ color: hasSelection ? colors.custom.red : colors.custom.grey }}
                    onClick={handleDelete}
                    disabled={!hasSelection}
                  />
                )}

                {store.tab === "tracks" ? (
                  <>
                    <MultiActionButton
                      name={store.isTrackList ? "ViewModule" : "ViewList"}
                      tooltip={store.isTrackList ? "Show as Cards" : "Show as List"}
                      onClick={store.toggleIsTrackList}
                    />

                    <FileActions itemLabel="tracks" store={store.tracks} />
                  </>
                ) : (
                  <SelectionButtons itemLabel={store.tab} store={search} toast={toast} />
                )}
              </View>
            </UniformList>
          }
        >
          <View flex={1} position="relative" overflow="hidden">
            <SearchLoadingOverlay store={search} />

            {store.tab === "tracks" && store.isTrackList ? (
              <View
                ref={cardsRef}
                column
                height="100%"
                overflow="hidden auto"
                padding={{ all: "0.3rem" }}
                tabIndex={1}
                onKeyDown={handleKeyPress}
              >
                {store.tracks.results.length ? (
                  store.tracks.results.map((file, index) => (
                    <MusicTrackRow
                      key={file.id}
                      carouselFileIds={store.tracks.carouselFileIds}
                      file={file}
                      number={(page - 1) * store.tracks.pageSize + index + 1}
                      onPlay={handlePlayTrack}
                      search={store.tracks}
                    />
                  ))
                ) : (
                  <CenteredText text="No tracks found" />
                )}
              </View>
            ) : (
              <CardGrid
                ref={cardsRef}
                cards={
                  store.tab === "tracks"
                    ? store.tracks.results.map((file) => (
                        <MusicTrackCard
                          key={file.id}
                          carouselFileIds={store.tracks.carouselFileIds}
                          file={file}
                          onPlay={handlePlayTrack}
                          search={store.tracks}
                        />
                      ))
                    : store.tab === "albums"
                      ? store.albums.results.map((album) => (
                          <MusicAlbumCard key={album.id} album={album} search={store.albums} />
                        ))
                      : store.tab === "artists"
                        ? store.artists.results.map((artist) => (
                            <MusicArtistCard
                              key={artist.id}
                              artist={artist}
                              search={store.artists}
                            />
                          ))
                        : store.playlists.results.map((playlist) => (
                            <MusicPlaylistCard
                              key={playlist.id}
                              playlist={playlist}
                              search={store.playlists}
                            />
                          ))
                }
                cardsProps={{ onKeyDown: handleKeyPress, tabIndex: 1 }}
                maxCards={8}
                noResultsText={`No ${store.tab} found`}
                height="100%"
              />
            )}
          </View>

          <MusicPlayerBar />

          <Pagination
            inline
            count={pageCount}
            page={page}
            onChange={handlePageChange}
            isLoading={search.isPageCountLoading && !search.isLoading}
            onFullLoad={handleFullPageLoad}
            className={css.pagination}
          />
        </Card>
      </Modal.Content>

      {isPlaylists && (
        <Modal.Footer>
          <Button
            text="Import"
            icon="Download"
            onClick={handleImport}
            colorOnHover={colors.custom.blue}
          />

          <Button
            text="Create"
            icon="Add"
            onClick={handleCreate}
            colorOnHover={colors.custom.blue}
          />
        </Modal.Footer>
      )}
    </View>
  );
});

interface ClassesProps {
  background: CssColor | undefined;
}

const useClasses = makeClasses((props: ClassesProps) => ({
  root: {
    background: props.background,
  },
  pagination: {
    backgroundColor: props.background,
  },
}));
