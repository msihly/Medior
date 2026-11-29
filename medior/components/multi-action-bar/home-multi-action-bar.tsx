import { SortValue } from "medior/store/_generated";
import { Chip, Comp, FileActions, FileActionsProps, FileFilter, View } from "medior/components";
import { FileSearch, useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { SearchTabs, SelectedFilesTooltip } from ".";

interface HomeMultiActionBarProps extends Pick<FileActionsProps, "menu"> {
  /** A search other than the Files view's, which shows no filter menu or search tabs. */
  store?: FileSearch;
}

/** A file search's controls, as the header of the card showing its results, with the shared file actions at the far right. */
export const HomeMultiActionBar = Comp(
  ({ menu, store: suppliedStore }: HomeMultiActionBarProps) => {
    const stores = useStores();
    const store = suppliedStore ?? stores.file.shownSearch;

    const sourceSortValue = suppliedStore
      ? undefined
      : ((store.cachedFilterProps as { sortValue?: SortValue })?.sortValue ?? store.sortValue);

    return (
      <View row flex={1} align="center" justify="space-between">
        <View row align="center" spacing="0.5rem">
          {!suppliedStore && <FileFilter.Menu store={store} />}

          {!suppliedStore && <SearchTabs />}

          {store.isArchiveOpen && <Chip label="Archived" bgColor={colors.custom.red} />}

          {store.selectedIds.length > 0 && <SelectedFilesTooltip store={store} />}
        </View>

        <View row align="center" spacing="0.5rem">
          <FileActions
            isQueryDisabled={!!suppliedStore && !store.results.length}
            menu={menu}
            sourceSortValue={sourceSortValue}
            store={store}
          />
        </View>
      </View>
    );
  },
);
