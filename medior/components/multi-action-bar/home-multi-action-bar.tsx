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

    // Without a supplied search, the tabs truncate to keep the bar within its card; a supplied search's bar keeps its content's width beside other header controls.
    return (
      <View
        row
        flex={1}
        align="center"
        justify="space-between"
        minWidth={suppliedStore ? undefined : 0}
      >
        <View row align="center" spacing="0.5rem" minWidth={0}>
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
