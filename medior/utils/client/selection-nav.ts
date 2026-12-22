import { KeyboardEvent } from "react";
import { getNavHotkeyKey, isDeepEqual, NavHotkeys } from "medior/utils/common";
import { toast } from "./toast";

type NavKey = keyof NavHotkeys;

interface NavStore {
  selectedIds: string[];
  toggleSelected: (selected: { id: string; isSelected: boolean }[]) => unknown;
}

interface NavTarget {
  getIndex: (count: number, lineLength: number) => number;
  gridOffset: number;
}

export interface NavGrid {
  element: Element;
  ids: string[];
  store: NavStore;
}

export interface NavPaging {
  onPageChange: (page: number) => Promise<unknown>;
  page: number;
  pageCount: number;
}

export interface NavSearch extends NavStore {
  page: number;
  pageCount: number;
  results: { id: string }[];
}

export interface SelectionNavProps {
  getGrids: () => NavGrid[];
  getPaging?: () => NavPaging;
  hotkeys: NavHotkeys;
}

export interface SearchNavProps extends Pick<SelectionNavProps, "hotkeys"> {
  getSearch: () => NavSearch;
  onPageChange?: (page: number) => Promise<unknown>;
}

const pagingContainers = new WeakSet<Element>();

const getLineLength = (element: Element) => {
  const items = Array.from(element?.children ?? []) as HTMLElement[];

  return Math.max(1, items.filter((item) => item.offsetTop === items[0].offsetTop).length);
};

const getShownGrids = (getGrids: () => NavGrid[]) => getGrids().filter(({ ids }) => ids.length);

const stayAt = (index: number): NavTarget => ({ getIndex: () => index, gridOffset: 0 });

const getNavTarget = (key: NavKey, index: number, count: number, lineLength: number): NavTarget => {
  const column = index % lineLength;
  const lastIndex = count - 1;

  if (index < 0) return stayAt(key === "below" || key === "next" ? 0 : lastIndex);
  else if (key === "next")
    return index < lastIndex ? stayAt(index + 1) : { getIndex: () => 0, gridOffset: 1 };
  else if (key === "previous")
    return index > 0 ? stayAt(index - 1) : { getIndex: (newCount) => newCount - 1, gridOffset: -1 };
  else if (key === "below" && index + lineLength <= lastIndex) return stayAt(index + lineLength);
  else if (key === "below" && Math.floor(index / lineLength) < Math.floor(lastIndex / lineLength))
    return stayAt(lastIndex);
  else if (key === "below")
    return {
      getIndex: (newCount, newLineLength) => Math.min(column, newLineLength - 1, newCount - 1),
      gridOffset: 1,
    };
  else if (index >= lineLength) return stayAt(index - lineLength);
  else
    return {
      getIndex: (newCount, newLineLength) =>
        Math.min(
          Math.floor((newCount - 1) / newLineLength) * newLineLength +
            Math.min(column, newLineLength - 1),
          newCount - 1,
        ),
      gridOffset: -1,
    };
};

const selectItem = ({
  fromStore,
  grid,
  selectedId,
  target,
}: {
  fromStore: NavStore;
  grid: NavGrid;
  selectedId: string;
  target: NavTarget;
}) => {
  const index = target.getIndex(grid.ids.length, getLineLength(grid.element));
  const id = grid.ids[index];
  const item = grid.element?.children.length === grid.ids.length && grid.element.children[index];

  if (fromStore === grid.store)
    grid.store.toggleSelected([
      { id: selectedId, isSelected: false },
      { id, isSelected: true },
    ]);
  else {
    fromStore.toggleSelected([{ id: selectedId, isSelected: false }]);
    grid.store.toggleSelected([{ id, isSelected: true }]);
  }

  if (item) item.scrollIntoView({ block: "nearest" });
};

const moveSelection = async ({
  container,
  getGrids,
  getPaging,
  key,
  selectedId,
}: Omit<SelectionNavProps, "hotkeys"> & {
  container: Element;
  key: NavKey;
  selectedId: string;
}) => {
  try {
    const grids = getShownGrids(getGrids);
    const foundIndex = grids.findIndex(({ ids }) => ids.includes(selectedId));
    const gridIndex =
      foundIndex < 0
        ? grids.findIndex(({ store }) => store.selectedIds.includes(selectedId))
        : foundIndex;
    const grid = grids[gridIndex];
    if (!grid) return;

    const lineLength = getLineLength(grid.element);
    const target = getNavTarget(key, grid.ids.indexOf(selectedId), grid.ids.length, lineLength);
    const targetGrid = grids[gridIndex + target.gridOffset];

    if (targetGrid) selectItem({ fromStore: grid.store, grid: targetGrid, selectedId, target });
    else if (getPaging) {
      const { onPageChange, page, pageCount } = getPaging();
      const nextPage = page + target.gridOffset;
      if (nextPage < 1 || nextPage > pageCount) return;

      const pageIds = grids.flatMap(({ ids }) => ids);

      pagingContainers.add(container);

      await onPageChange(nextPage);
      await new Promise((resolve) => requestAnimationFrame(resolve));

      const pageGrids = getShownGrids(getGrids);
      const pageGrid = target.gridOffset > 0 ? pageGrids[0] : pageGrids.at(-1);
      const shownIds = pageGrids.flatMap(({ ids }) => ids);
      const isPageShown = getPaging().page === nextPage && !isDeepEqual(shownIds, pageIds);

      if (isPageShown && pageGrid)
        selectItem({ fromStore: grid.store, grid: pageGrid, selectedId, target });
    }
  } catch (error) {
    toast.error(error);
  } finally {
    pagingContainers.delete(container);
  }
};

export const navigateSelection = (
  event: KeyboardEvent,
  { hotkeys, ...props }: SelectionNavProps,
) => {
  const key = getNavHotkeyKey(event, hotkeys);
  if (!key) return false;

  const container = event.currentTarget;
  const selectedIds = new Set(props.getGrids().flatMap(({ store }) => store.selectedIds));

  if (container.contains(event.target as Node) && selectedIds.size === 1) {
    event.preventDefault();

    if (!pagingContainers.has(container))
      moveSelection({ ...props, container, key, selectedId: [...selectedIds][0] });
  }

  return true;
};

export const navigateSearch = (
  event: KeyboardEvent,
  { getSearch, hotkeys, onPageChange }: SearchNavProps,
) => {
  const element = event.currentTarget;

  const getGrids = () => {
    const search = getSearch();

    return [{ element, ids: search.results.map(({ id }) => id), store: search }];
  };

  const getPaging = () => {
    const { page, pageCount } = getSearch();

    return { onPageChange, page, pageCount };
  };

  return navigateSelection(event, {
    getGrids,
    getPaging: onPageChange ? getPaging : undefined,
    hotkeys,
  });
};
