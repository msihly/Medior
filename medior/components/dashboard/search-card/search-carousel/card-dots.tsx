import { Comp, IconButton, View } from "medior/components";
import { colors } from "medior/utils/client";

interface CardDotsProps {
  count: number;
  index: number;
  onChange: (index: number) => void;
}

export const CardDots = Comp(({ count, index, onChange }: CardDotsProps) => (
  <View row justify="center" wrap="wrap">
    {Array.from({ length: count }, (_, dotIndex) => (
      <IconButton
        key={dotIndex}
        name="Circle"
        color={dotIndex === index ? colors.custom.white : colors.custom.grey}
        iconProps={{ size: "0.6rem" }}
        padding={{ all: "0.2rem" }}
        onClick={() => onChange(dotIndex)}
      />
    ))}
  </View>
));
