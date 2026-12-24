import { useContext } from "react";
import { List } from "react-window";
import { CenteredText, Chip, Comp, Input, ProgressCircle, View } from "medior/components";
import { useStores } from "medior/store";
import { Fmt } from "medior/utils/common";
import { BookReaderContext } from "./context";
import { SearchRow } from "./search-row";
import { BookMatch } from "./types";

const ROW_HEIGHT = 84;

export const SearchPanel = Comp(() => {
  const stores = useStores();
  const store = stores.book.reader;

  const { search } = useContext(BookReaderContext);

  const handleOpen = (match: BookMatch) => {
    search.setActiveMatch(match);
    store.goTo({ offset: match.start, section: match.section });
  };

  return (
    <View column flex={1} minHeight={0} spacing="0.5rem">
      <View row align="center" spacing="0.5rem">
        <Input
          value={search.query}
          setValue={search.setQuery}
          placeholder="Search"
          autoFocus
          dense
          flex={1}
          adornment={
            search.isSearching && (
              <ProgressCircle color="inherit" size={16} variant="indeterminate" />
            )
          }
        />

        {search.matches.length > 0 && (
          <Chip
            label={`${Fmt.commas(search.matches.length)}${search.isLimited ? "+" : ""}`}
            minWidth="3rem"
          />
        )}
      </View>

      {search.matches.length > 0 ? (
        <List
          rowComponent={SearchRow}
          rowCount={search.matches.length}
          rowHeight={ROW_HEIGHT}
          rowProps={{
            activeMatch: search.activeMatch,
            getLabel: store.getSectionLabel,
            matches: search.matches,
            onOpen: handleOpen,
          }}
        />
      ) : (
        search.hasSearched && <CenteredText text="No matches" />
      )}
    </View>
  );
});
