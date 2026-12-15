import { ReactNode } from "react";
import { Comp, MEDIA_PROGRAM_BORDER, MEDIA_PROGRAM_RADIUS, Text, View } from "medior/components";
import { colors } from "medior/utils/client";
import { AboutRow } from "./about-row";

export interface MediaProgramAboutRowsProps {
  children?: ReactNode;
  rows: { label: string; value: string }[];
}

export const MediaProgramAboutRows = Comp(({ children, rows }: MediaProgramAboutRowsProps) => (
  <View
    column
    padding={{ all: "0.4rem 0.75rem" }}
    bgColor={colors.foreground}
    borders={{ all: MEDIA_PROGRAM_BORDER }}
    borderRadiuses={{ all: MEDIA_PROGRAM_RADIUS }}
  >
    {children}

    {rows.map(({ label, value }) => (
      <AboutRow
        key={label}
        label={label}
        value={
          <Text fontSize="0.85em" fontWeight={500} textAlign="right" whiteSpace="normal">
            {value}
          </Text>
        }
      />
    ))}
  </View>
));
