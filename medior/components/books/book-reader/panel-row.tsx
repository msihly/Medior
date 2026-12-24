import { Comp, View, ViewProps } from "medior/components";
import { colors, makeClasses } from "medior/utils/client";
import { CONTROL_RADIUS } from "medior/utils/common";

export interface PanelRowProps extends ViewProps {
  isActive?: boolean;
}

export const PanelRow = Comp(({ children, isActive = false, ...props }: PanelRowProps) => {
  const { css } = useClasses({ isActive });

  return (
    <View
      {...props}
      borderRadiuses={{ all: CONTROL_RADIUS }}
      padding={{ all: "0.25rem 0.5rem", ...props.padding }}
      className={css.row}
    >
      {children}
    </View>
  );
});

interface ClassesProps extends Pick<PanelRowProps, "isActive"> {}

const useClasses = makeClasses((props: ClassesProps) => ({
  row: {
    backgroundColor: props.isActive ? colors.control : undefined,
    cursor: "pointer",
    transition: "background-color 150ms ease",
    "&:hover": {
      backgroundColor: colors.control,
    },
  },
}));
