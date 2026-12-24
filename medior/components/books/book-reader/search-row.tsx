import { RowComponentProps } from "react-window";
import { Text } from "medior/components";
import { colors, makeClasses } from "medior/utils/client";
import { PanelRow } from "./panel-row";
import { BookMatch } from "./types";

export interface SearchRowProps {
  activeMatch: BookMatch | null;
  getLabel: (section: number) => string;
  matches: BookMatch[];
  onOpen: (match: BookMatch) => void;
}

export const SearchRow = ({
  activeMatch,
  getLabel,
  index,
  matches,
  onOpen,
  style,
}: RowComponentProps<SearchRowProps>) => {
  const { css } = useClasses(null);

  const match = matches[index];

  const handleClick = () => onOpen(match);

  return (
    <PanelRow style={style} column isActive={match === activeMatch} onClick={handleClick}>
      <Text color={colors.custom.lightGrey} fontSize="0.8em">
        {getLabel(match.section)}
      </Text>

      <Text whiteSpace="normal" overflowWrap="anywhere" className={css.excerpt}>
        {match.before}

        <Text component="mark" className={css.match}>
          {match.text}
        </Text>

        {match.after}
      </Text>
    </PanelRow>
  );
};

const useClasses = makeClasses({
  excerpt: {
    display: "-webkit-box",
    WebkitBoxOrient: "vertical",
    WebkitLineClamp: 3,
  },
  match: {
    backgroundColor: "rgb(255 152 0 / 0.35)",
    color: "inherit",
    whiteSpace: "inherit",
  },
});
