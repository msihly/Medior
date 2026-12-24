import type { BookSearch, FileSearch } from "medior/store";

const BOOK_READING_KEYS = ["bookmarks", "dateRead", "highlights", "positions", "progress"];

const getFilters = (search: BookSearch | FileSearch) =>
  (search.cachedFilterProps ?? search.getFilterProps()) as Record<string, any>;

export const bookChangeAffectsSearch = (search: BookSearch, key: string) => {
  const filters = getFilters(search);
  const [sortKey] = (filters.sortValue ?? search.sortValue).key.split(".");

  if (key === sortKey) return true;
  else if (key === "status") return filters.excludedStatuses.length > 0;
  else return !BOOK_READING_KEYS.includes(key);
};

export const canEnterSearch = (search: FileSearch, updates: Record<string, any>) => {
  const filters = getFilters(search);

  return (
    typeof updates.isArchived !== "boolean" ||
    typeof filters.isArchived !== "boolean" ||
    updates.isArchived === filters.isArchived
  );
};

export const dateModifiedAffectsSearch = (search: FileSearch) => {
  const filters = getFilters(search);

  return (
    (filters.sortValue ?? search.sortValue).key === "dateModified" ||
    !!filters.dateModifiedStart ||
    !!filters.dateModifiedEnd ||
    filters.dateModifiedLastDays > 0
  );
};

export const sortsAfterPage = (search: FileSearch, updates: Record<string, any>) => {
  const { isDesc, key } = getFilters(search).sortValue ?? search.sortValue;
  const lastValue = search.results.at(-1)?.[key];
  const value = updates[key];

  if (search.page !== 1 || search.results.length < search.pageSize) return false;
  if (value === null || value === undefined || lastValue === null || lastValue === undefined)
    return false;

  return isDesc ? value < lastValue : value > lastValue;
};

export const tagChangesAffectSearch = (search: FileSearch, tagIds: string[]) => {
  const changedIds = new Set(tagIds);

  return (
    Boolean(getFilters(search).numOfTags?.logOp) ||
    search.tags.some(
      (tag) =>
        changedIds.has(tag.id) ||
        (tag.searchType?.includes("Desc") && tag.descendantIds?.some((id) => changedIds.has(id))),
    )
  );
};
