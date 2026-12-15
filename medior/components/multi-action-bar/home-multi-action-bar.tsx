import { Chip, Comp, FileActions, FileActionsProps, FileFilter, View } from "medior/components";
import { FileSearch, useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { SearchTabs, SelectedFilesTooltip } from ".";

interface HomeMultiActionBarProps extends Pick<FileActionsProps, "menu"> {
  store?: FileSearch;
}

export const HomeMultiActionBar = Comp(
  ({ menu, store: suppliedStore }: HomeMultiActionBarProps) => {
    const stores = useStores();
    const store = suppliedStore ?? stores.file.shownSearch;

    const sourceSortValue = suppliedStore ? undefined : store.searchedSortValue;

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
