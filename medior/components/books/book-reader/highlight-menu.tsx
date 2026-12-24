import { Comp, IconButton, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, CssColor, makeClasses, toast } from "medior/utils/client";
import { BOOK_HIGHLIGHT_COLORS, CONTROL_RADIUS } from "medior/utils/common";
import { BookSelection } from "./types";

const EDGE_WIDTH = 110;

const MENU_HEIGHT = 48;

const TOP_BAR_HEIGHT = 48;

export interface HighlightMenuProps {
  onClose: () => void;
  selection: BookSelection;
}

export const HighlightMenu = Comp(({ onClose, selection }: HighlightMenuProps) => {
  const stores = useStores();
  const store = stores.book.reader;

  const { highlightId, left, top } = selection;
  const isBelow = top - MENU_HEIGHT < TOP_BAR_HEIGHT;

  const { css } = useClasses({
    left: Math.max(EDGE_WIDTH, Math.min(window.innerWidth - EDGE_WIDTH, left)),
    top: isBelow ? top + MENU_HEIGHT / 2 : top - MENU_HEIGHT,
  });

  const handleColor = async (color: string) => {
    const { end, section, start, text } = selection;

    closeMenu();

    const res = highlightId
      ? await store.recolorHighlight({ color, highlightId })
      : await store.addHighlight({ color, end, section, start, text });
    if (!res.success) toast.error(res.error);
  };

  const handleDelete = async () => {
    closeMenu();

    const res = await store.deleteMark(highlightId);
    if (!res.success) toast.error(res.error);
  };

  const closeMenu = () => {
    window.getSelection()?.removeAllRanges();
    onClose();
  };

  return (
    <View
      row
      align="center"
      padding={{ all: "0.15rem" }}
      bgColor={colors.overlay}
      borders={{ all: `1px solid ${colors.border}` }}
      borderRadiuses={{ all: CONTROL_RADIUS }}
      className={css.menu}
    >
      {BOOK_HIGHLIGHT_COLORS.map((color) => (
        <IconButton
          key={color}
          name="Circle"
          onClick={() => handleColor(color)}
          iconProps={{ color: color as CssColor }}
        />
      ))}

      {highlightId && (
        <IconButton
          name="Delete"
          tooltip="Delete"
          onClick={handleDelete}
          iconProps={{ color: colors.custom.red }}
        />
      )}
    </View>
  );
});

interface ClassesProps {
  left: number;
  top: number;
}

const useClasses = makeClasses((props: ClassesProps) => ({
  menu: {
    left: props.left,
    position: "fixed",
    top: props.top,
    transform: "translateX(-50%)",
    zIndex: 20,
  },
}));
