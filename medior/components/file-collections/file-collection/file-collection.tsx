import { ReactNode } from "react";
import {
  Card,
  Chip,
  Comp,
  FileBase,
  FileCard,
  RatingButton,
  TagRow,
  Text,
  View,
} from "medior/components";
import { makeTileClickHandler } from "medior/components/files/hooks";
import { FileCollection as FileCollType, FileCollectionSearch, useStores } from "medior/store";
import { colors, CSS, toast } from "medior/utils/client";
import { Fmt, getCountLabel } from "medior/utils/common";
import { FileCollectionContextMenu } from "./file-collection-context-menu";

export interface FileCollectionProps {
  collection: FileCollType;
  disableSelection?: boolean;
  previewHeight?: CSS["height"];
  previewWidth?: CSS["width"];
  rightNode?: ReactNode;
  search?: FileCollectionSearch;
}

export const FileCollection = Comp(
  ({
    collection,
    disableSelection = false,
    previewHeight = 250,
    previewWidth = 230,
    rightNode,
    search,
  }: FileCollectionProps) => {
    const stores = useStores();

    const shownSearch = search ?? stores.collection.manager.search;

    const handleClick = makeTileClickHandler({
      disabled: disableSelection,
      id: collection.id,
      select: shownSearch.handleSelect,
    });

    const handleRating = async (rating: number) => {
      const res = await stores.collection.updateCollRating({ id: collection.id, rating });
      if (!res.success) toast.error(res.error);
    };

    const openCollection = async () => {
      stores.collection.editor.setIsOpen(true);

      const res = await stores.collection.editor.loadCollection(collection.id);
      if (!res.success) toast.error(res.error);
    };

    return (
      <FileCollectionContextMenu collection={collection}>
        <FileBase.Container
          height="100%"
          onClick={handleClick}
          onDoubleClick={openCollection}
          selected={!disableSelection && shownSearch.getIsSelected(collection.id)}
        >
          <Card
            row
            height="100%"
            bgColor={colors.foregroundCard}
            padding={{ all: 0 }}
            overflow="hidden"
            headerProps={{ flex: "none", padding: { all: "0.5rem" } }}
            header={
              <View column spacing="0.5rem" width="100%">
                <View row align="center" justify="space-between" width="100%">
                  <View row align="center" spacing="0.5rem">
                    <RatingButton
                      disabled={disableSelection}
                      rating={collection.rating}
                      setRating={handleRating}
                    />

                    <Text color={colors.custom.lightBlue}>{collection.title}</Text>
                  </View>

                  <View row align="center" spacing="0.5rem">
                    {rightNode}

                    <Chip
                      label={getCountLabel(collection.fileCount, "file")}
                      height="1.5em"
                      width="6rem"
                    />

                    <Chip label={Fmt.bytes(collection.size ?? 0)} height="1.5em" width="6rem" />
                  </View>
                </View>

                {!collection.tags?.length ? null : (
                  <TagRow tags={collection.tags} limit={15} overflow="hidden" />
                )}
              </View>
            }
          >
            {collection.previewIds.map((id, idx) => (
              <FileCard
                key={idx}
                file={shownSearch.files.get(id)}
                store={stores.file.search}
                height={previewHeight}
                width={previewWidth}
                disabled
              />
            ))}
          </Card>
        </FileBase.Container>
      </FileCollectionContextMenu>
    );
  },
);
