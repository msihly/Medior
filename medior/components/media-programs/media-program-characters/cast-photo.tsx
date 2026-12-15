import { Comp, FileBase, Icon, View } from "medior/components";
import { colors, makeClasses } from "medior/utils/client";

interface CastPhotoProps {
  path: string | null;
}

export const CastPhoto = Comp(({ path }: CastPhotoProps) => {
  const { css } = useClasses(null);

  return (
    <View row flex="none" align="center" justify="center" className={css.photo}>
      {path ? (
        <FileBase.Image thumb={{ path }} title="" fit="cover" />
      ) : (
        <Icon name="Person" size="1.5rem" color={colors.custom.grey} />
      )}
    </View>
  );
});

const useClasses = makeClasses({
  photo: {
    backgroundColor: colors.background,
    borderRadius: "0.3rem",
    height: "3.5rem",
    overflow: "hidden",
    width: "2.6rem",
  },
});
