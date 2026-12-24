import { RowComponentProps } from "react-window";
import { View } from "medior/components";
import { PdfPage, PdfPageHandlers } from "./pdf-page";
import { PdfSource } from "./pdf-source";

export interface PdfScrollRowProps extends PdfPageHandlers {
  getRatio: (section: number) => number;
  source: PdfSource;
  width: number;
}

export const PdfScrollRow = ({
  getRatio,
  index,
  onRatio,
  onText,
  source,
  style,
  width,
}: RowComponentProps<PdfScrollRowProps>) => (
  <View style={style} row justify="center" minWidth="fit-content">
    <PdfPage
      onRatio={onRatio}
      onText={onText}
      ratio={getRatio(index)}
      section={index}
      source={source}
      width={width}
    />
  </View>
);
