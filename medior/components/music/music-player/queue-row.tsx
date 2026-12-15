import { RowComponentProps } from "react-window";
import { QueueItem } from "./queue-item";
import { QueueRowProps } from "./queue-row-props";

export const QueueRow = ({ index, store, style }: RowComponentProps<QueueRowProps>) => (
  <QueueItem index={index} store={store} style={style} />
);
