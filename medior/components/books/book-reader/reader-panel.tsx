import { Card, Comp, View } from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { ContentsPanel } from "./contents-panel";
import { HighlightsPanel } from "./highlights-panel";
import { SearchPanel } from "./search-panel";
import { BookSource } from "./types";

export interface ReaderPanelProps {
  source: BookSource;
}

export const ReaderPanel = Comp(({ source }: ReaderPanelProps) => {
  const stores = useStores();
  const store = stores.book.reader;

  return (
    <View
      column
      height="100%"
      padding={{ all: "0.5rem", top: stores.carousel.isPinned ? "0.5rem" : "3rem" }}
      bgColor="rgb(0 0 0 / 0.5)"
      maxWidth="21rem"
      minWidth="21rem"
    >
      <Card height="100%" width="100%" bgColor={colors.background}>
        {store.panel === "contents" ? (
          <ContentsPanel source={source} />
        ) : store.panel === "search" ? (
          <SearchPanel />
        ) : (
          <HighlightsPanel />
        )}
      </Card>
    </View>
  );
});
