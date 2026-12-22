import { KeyboardEvent } from "react";
import {
  CenteredText,
  Chip,
  Comp,
  MediaProgramSection,
  MusicAlbumCard,
  Pagination,
  SearchLoadingOverlay,
  View,
} from "medior/components";
import { MusicArtist, useStores } from "medior/store";
import { makeClasses, navigateSearch, toast } from "medior/utils/client";
import { getCountLabel, getItemNavHotkeys } from "medior/utils/common";

export const MusicArtistAlbums = Comp(() => {
  const stores = useStores();
  const store = stores.music.editor;

  const { css } = useClasses(null);

  const search = store.albumSearch;
  const albumCount = store.item instanceof MusicArtist ? store.item.albumCount : 0;

  const handleKeyDown = (event: KeyboardEvent) => {
    navigateSearch(event, {
      getSearch: () => search,
      hotkeys: getItemNavHotkeys(stores.home.settings.hotkeys.music),
      onPageChange: handlePageChange,
    });
  };

  const handlePageChange = async (page: number) => {
    const res = await search.loadFiltered({ page });
    if (!res.success) toast.error(res.error);
  };

  return (
    <MediaProgramSection title="Albums" info={<Chip label={getCountLabel(albumCount, "Album")} />}>
      <View column position="relative" minHeight="10rem" spacing="0.75rem">
        <SearchLoadingOverlay store={search} />

        {search.results.length ? (
          <View tabIndex={1} onKeyDown={handleKeyDown} className={css.grid}>
            {search.results.map((album) => (
              <MusicAlbumCard key={album.id} album={album} search={search} />
            ))}
          </View>
        ) : (
          <CenteredText text="No albums" />
        )}

        {search.pageCount > 1 && (
          <Pagination
            inline
            count={search.pageCount}
            page={search.page}
            onChange={handlePageChange}
            isLoading={search.isPageCountLoading && !search.isLoading}
          />
        )}
      </View>
    </MediaProgramSection>
  );
});

const useClasses = makeClasses({
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(12rem, 1fr))",
  },
});
