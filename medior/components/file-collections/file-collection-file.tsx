import { Comp, FileBase, useCardFooter } from "medior/components";
import { makeTileClickHandler, useFileDrag } from "medior/components/files/hooks";
import { File, FileSearch, useStores } from "medior/store";
import { colors, CSS, openCarouselWindow } from "medior/utils/client";

export interface FileCollectionFileProps {
  disabled?: boolean;
  file?: File;
  height?: CSS["height"];
  store: FileSearch;
  width?: CSS["width"];
}

export const FileCollectionFile = Comp(
  ({ disabled, file, height, store, width }: FileCollectionFileProps) => {
    const stores = useStores();
    const editor = stores.collection.editor;

    const fileDragProps = useFileDrag(file, editor.search.selectedIds);

    const { footerOffset, hasFooter } = useCardFooter(file);

    const fileIndex = editor.getIndexById(file.id);
    const hasChangedIndex = fileIndex !== editor.getOriginalIndex(file.id);

    const handleClick = makeTileClickHandler({
      disabled,
      id: file.id,
      select: editor.search.handleSelect,
    });

    const handleDoubleClick = () => {
      if (!disabled) openCarouselWindow({ file, selectedFileIds: editor.carouselFileIds });
    };

    return (
      <FileBase.ContextMenu
        {...{ disabled, file }}
        store={store}
        carouselFileIds={editor.carouselFileIds}
      >
        <FileBase.Tooltip {...{ file }}>
          <FileBase.Container
            {...{ disabled, height, width }}
            onClick={handleClick}
            onDoubleClick={handleDoubleClick}
            selected={editor.search.getIsSelected(file.id)}
            opacity={file.isArchived ? 0.5 : 1}
          >
            <FileBase.Image
              {...fileDragProps}
              {...{ disabled, height }}
              thumb={file.thumb}
              fileId={file.id}
              isCorrupted={file.isCorrupted}
              title={file.originalName}
              draggable
            >
              <FileBase.RatingChip position="top-left" rating={file.rating} />

              <FileBase.ExtAndIcons position="top-right" file={file} />

              <FileBase.Chip
                position="bottom-left"
                label={fileIndex + 1}
                bgColor={hasChangedIndex ? colors.custom.purple : undefined}
                hasFooter={hasFooter}
                footerOffset={footerOffset}
              />

              <FileBase.Duration
                position="bottom-right"
                file={file}
                hasFooter={hasFooter}
                footerOffset={footerOffset}
              />
            </FileBase.Image>

            <FileBase.CardFooter file={file} />
          </FileBase.Container>
        </FileBase.Tooltip>
      </FileBase.ContextMenu>
    );
  },
);
