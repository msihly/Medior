import { ReactNode } from "react";
import { Comp, Text, View } from "medior/components";
import { colors, makeClasses } from "medior/utils/client";

export interface MediaProgramPillGroupProps {
  children: ReactNode;
  label: string;
}

export const MediaProgramPillGroup = Comp(({ children, label }: MediaProgramPillGroupProps) => {
  const { css } = useClasses(null);

  return (
    <View column spacing="0.35rem">
      <Text
        color={colors.custom.lightGrey}
        fontSize="0.7em"
        fontWeight={600}
        textTransform="uppercase"
      >
        {label}
      </Text>

      <View row wrap="wrap" align="center" className={css.pills}>
        {children}
      </View>
    </View>
  );
});

const useClasses = makeClasses({
  pills: {
    gap: "0.3rem",
  },
});
