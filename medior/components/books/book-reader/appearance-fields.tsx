import { useMemo, useState } from "react";
import { Comp, Dropdown, NumInput, View } from "medior/components";
import { useStores } from "medior/store";
import { useFontFamilies } from "medior/utils/client";
import { BOOK_PAGE_COLORS, BookPageColor } from "medior/utils/common";

const BOOK_FONT = { label: "Book's Font", value: "book" };

const MAX_FONT_SIZE = 48;

const MAX_LINE_HEIGHT = 3;

const MIN_FONT_SIZE = 10;

const MIN_LINE_HEIGHT = 1;

export const AppearanceFields = Comp(() => {
  const stores = useStores();
  const store = stores.book.reader;

  const families = useFontFamilies();

  const [fontSize, setFontSize] = useState(store.style.fontSize);
  const [lineHeight, setLineHeight] = useState(store.style.lineHeight);

  const fontOptions = useMemo(
    () => [BOOK_FONT, ...families.map((family) => ({ label: family, value: family }))],
    [families],
  );

  const handleFont = (value: string) =>
    store.updateStyle({ fontFamily: value === BOOK_FONT.value ? "" : value });

  const handleFontSize = (value: number) => {
    setFontSize(value);

    if (value >= MIN_FONT_SIZE && value <= MAX_FONT_SIZE) store.updateStyle({ fontSize: value });
  };

  const handleLineHeight = (value: number) => {
    setLineHeight(value);

    if (value >= MIN_LINE_HEIGHT && value <= MAX_LINE_HEIGHT)
      store.updateStyle({ lineHeight: value });
  };

  const handlePageColor = (pageColor: BookPageColor) => store.updateStyle({ pageColor });

  return (
    <View column spacing="0.75rem" padding={{ all: "0.5rem 0.75rem 1rem" }}>
      <Dropdown
        header="Font"
        options={fontOptions}
        value={store.style.fontFamily || BOOK_FONT.value}
        setValue={handleFont}
      />

      <View row spacing="0.75rem">
        <NumInput
          header="Size"
          value={fontSize}
          setValue={handleFontSize}
          maxValue={MAX_FONT_SIZE}
          minValue={MIN_FONT_SIZE}
        />

        <NumInput
          header="Line Spacing"
          value={lineHeight}
          setValue={handleLineHeight}
          maxValue={MAX_LINE_HEIGHT}
          minValue={MIN_LINE_HEIGHT}
        />
      </View>

      <Dropdown<BookPageColor>
        header="Page Color"
        options={BOOK_PAGE_COLORS}
        value={store.style.pageColor}
        setValue={handlePageColor}
      />
    </View>
  );
});
