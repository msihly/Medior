import { Fragment } from "react";
import { Comp, View } from "medior/components";
import { makeClasses } from "medior/utils/client";
import { DashboardCardDef, DashboardCardSize } from "medior/utils/common";
import { ResultItem } from "./result-item";

export const CARD_SIZE_WIDTHS: Record<DashboardCardSize, string> = {
  large: "16rem",
  medium: "12rem",
  small: "9rem",
};

interface SearchResultsProps extends Pick<DashboardCardDef, "cardSize" | "display"> {
  items: ResultItem[];
}

export const SearchResults = Comp(
  ({ cardSize = "medium", display, items }: SearchResultsProps, ref) => {
    const { css } = useClasses({ cardSize });

    return display === "list" ? (
      <View ref={ref} column>
        {items.map((item) => (
          <Fragment key={item.id}>{item.row}</Fragment>
        ))}
      </View>
    ) : items[0]?.searchType === "FileCollection" ? (
      <View ref={ref} column spacing="0.5rem">
        {items.map((item) => (
          <Fragment key={item.id}>{item.card}</Fragment>
        ))}
      </View>
    ) : (
      <View ref={ref} className={css.grid}>
        {items.map((item) => (
          <View key={item.id} minWidth={0} className={css.cell}>
            {item.card}
          </View>
        ))}
      </View>
    );
  },
);

interface ClassesProps extends Pick<SearchResultsProps, "cardSize"> {}

const useClasses = makeClasses((props: ClassesProps) => ({
  grid: {
    display: "grid",
    gridTemplateColumns: `repeat(auto-fill, minmax(${CARD_SIZE_WIDTHS[props.cardSize]}, 1fr))`,
    alignContent: "start",
    gap: "0.3rem",
  },
  cell: {
    containerType: "inline-size",
  },
}));
