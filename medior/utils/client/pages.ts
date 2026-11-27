import { useEffect } from "react";

interface PagedSearch {
  isLoading: boolean;
  isPageCountLoading: boolean;
  page: number;
  pageCount: number;
}

/** Moves a search left past its last page, such as by removing its results, to the last page once it isn't loading or paused. */
export const useLastPageClamp = (
  search: PagedSearch,
  goToPage: (page: number) => unknown,
  isPaused = false,
) => {
  useEffect(() => {
    if (
      !isPaused &&
      !search.isLoading &&
      !search.isPageCountLoading &&
      search.page > Math.max(search.pageCount, 1)
    )
      goToPage(Math.max(search.pageCount, 1));
  }, [isPaused, search.isLoading, search.isPageCountLoading, search.page, search.pageCount]);
};
