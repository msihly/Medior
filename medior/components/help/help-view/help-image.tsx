import { Comp, Text, View } from "medior/components";
import { colors, makeClasses } from "medior/utils/client";
import { ShotName } from "medior/utils/common";

const IMAGES = import.meta.glob<string>("/docs/shots/*.png", {
  eager: true,
  import: "default",
  query: "?url",
});

interface HelpImageProps {
  shot: ShotName;
}

export const HelpImage = Comp(({ shot }: HelpImageProps) => {
  const { css } = useClasses(null);

  const fileName = `${shot}.png`;
  const src = IMAGES[`/docs/shots/${fileName}`];

  return src ? (
    <View component="img" src={src} alt={fileName} draggable={false} className={css.image} />
  ) : (
    <View column align="center" justify="center" className={css.placeholder}>
      <Text preset="sub-text">{fileName}</Text>
    </View>
  );
});

const useClasses = makeClasses({
  image: {
    border: `1px solid ${colors.border}`,
    borderRadius: "0.3rem",
    maxWidth: "100%",
  },
  placeholder: {
    border: `1px dashed ${colors.border}`,
    borderRadius: "0.3rem",
    height: "12rem",
    width: "100%",
  },
});
