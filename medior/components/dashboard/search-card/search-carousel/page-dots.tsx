import { Comp, IconButton, View } from "medior/components";
import { colors } from "medior/utils/client";

interface PageDotsProps {
  count: number;
  onChange: (page: number) => void;
  page: number;
}

export const PageDots = Comp(({ count, onChange, page }: PageDotsProps) => (
  <View row justify="center" wrap="wrap">
    {Array.from({ length: count }, (_, index) => index + 1).map((dotPage) => (
      <IconButton
        key={dotPage}
        name="Circle"
        color={dotPage === page ? colors.custom.white : colors.custom.grey}
        iconProps={{ size: "0.6rem" }}
        padding={{ all: "0.2rem" }}
        onClick={() => onChange(dotPage)}
      />
    ))}
  </View>
));
