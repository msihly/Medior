import { Comp, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { CssColor } from "medior/utils/client";

export interface ReaderFooterProps {
  color: CssColor;
}

export const ReaderFooter = Comp(({ color }: ReaderFooterProps) => {
  const stores = useStores();
  const store = stores.book.reader;

  const label = store.view
    ? `${store.chapter?.label ?? store.getSectionLabel(store.view.start.section)} · ${Math.floor(store.view.percent)}%`
    : "";

  return (
    <View row flex="none" justify="center" width="100%" padding={{ all: "0.2rem 1rem 0.4rem" }}>
      <Text minHeight="1.2em" color={color} fontSize="0.85em">
        {label}
      </Text>
    </View>
  );
});
