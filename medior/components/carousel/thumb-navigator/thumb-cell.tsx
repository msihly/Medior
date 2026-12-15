import { CellComponentProps } from "react-window";
import { CarouselThumb } from "medior/components";

export interface ThumbCellProps {
  fileIds: string[];
  isDragging: boolean;
}

export const ThumbCell = ({
  columnIndex,
  fileIds,
  isDragging,
  style,
}: CellComponentProps<ThumbCellProps>) => (
  <CarouselThumb id={fileIds[columnIndex]} isDragging={isDragging} style={style} />
);
