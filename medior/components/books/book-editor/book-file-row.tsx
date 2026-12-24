import { MouseEvent } from "react";
import {
  Button,
  Chip,
  Comp,
  FileBase,
  IconButton,
  MEDIA_PROGRAM_BUTTON_PROPS,
  Text,
  View,
} from "medior/components";
import { File, useStores } from "medior/store";
import { colors, makeClasses, toast } from "medior/utils/client";
import { CONTROL_RADIUS, Fmt } from "medior/utils/common";
import { getIsDocument } from "medior/utils/server";

export interface BookFileRowProps {
  file: File;
}

export const BookFileRow = Comp(({ file }: BookFileRowProps) => {
  const stores = useStores();
  const store = stores.book.editor;

  const { css } = useClasses(null);

  const book = store.book;
  const isDocument = getIsDocument(file.ext);
  const position = book.getPosition(file.id);

  const handleDetach = async () => {
    const res = await stores.book.detachFile({ fileId: file.id, id: book.id });
    if (!res.success) toast.error(res.error);
  };

  const handleMenu = (event: MouseEvent<HTMLElement>) => {
    const { clientX, clientY } = event;

    event.currentTarget.dispatchEvent(
      new window.MouseEvent("contextmenu", { bubbles: true, clientX, clientY }),
    );
  };

  const handleRead = async () => {
    const res = await stores.book.read({ book, fileId: file.id });
    if (!res.success) toast.error(res.error);
  };

  return (
    <FileBase.ContextMenu
      file={file}
      store={store.files}
      carouselFileIds={book.fileIds}
      extraMenuItems={
        book.fileIds.length > 1
          ? [{ divider: "bottom", icon: "LinkOff", label: "Detach", onClick: handleDetach }]
          : []
      }
    >
      <View
        row
        align="center"
        spacing="0.75rem"
        padding={{ all: "0.3rem 0.6rem" }}
        borderRadiuses={{ all: CONTROL_RADIUS }}
        className={css.row}
      >
        <Chip label={file.ext.toUpperCase()} width="4rem" />

        <Text flex={1} minWidth={0} tooltip={file.originalName}>
          {file.originalName}
        </Text>

        <Text minWidth="5rem" textAlign="right" color={colors.custom.lightGrey}>
          {Fmt.bytes(file.size)}
        </Text>

        <Text minWidth="4.5rem" textAlign="right" color={colors.custom.lightGrey}>
          {isDocument ? `${Math.round(position?.percent ?? 0)}%` : Fmt.duration(file.duration)}
        </Text>

        <Button
          {...MEDIA_PROGRAM_BUTTON_PROPS}
          text={isDocument ? "Read" : "Play"}
          icon={isDocument ? "AutoStories" : "PlayArrow"}
          onClick={handleRead}
          width="5rem"
        />

        <IconButton name="MoreHoriz" tooltip="More Actions" onClick={handleMenu} />
      </View>
    </FileBase.ContextMenu>
  );
});

const useClasses = makeClasses({
  row: {
    transition: "background-color 150ms ease",
    userSelect: "none",
    "&:hover": {
      backgroundColor: colors.control,
    },
  },
});
