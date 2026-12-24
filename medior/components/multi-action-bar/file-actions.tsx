import { useState } from "react";
import { SortValue } from "medior/store/_generated";
import {
  Comp,
  deselectAll,
  DeselectAllButton,
  IconName,
  IconProps,
  ListItem,
  MenuButton,
  MultiActionButton,
  SelectAllButton,
  selectAllInQuery,
  SelectAllInQueryButton,
  selectAllInView,
  SelectionButtonsProps,
} from "medior/components";
import { FileSearch, handleReingest, useStores } from "medior/store";
import { colors, openHomeView, toast } from "medior/utils/client";
import { Fmt } from "medior/utils/common";
import { SelectFilesModal } from "./select-files-modal";

interface FileAction {
  icon: IconName;
  iconProps?: Partial<IconProps>;
  label: string;
  onClick: () => void;
  reason: string;
}

export interface FileActionsProps {
  isQueryDisabled?: boolean;
  itemLabel?: string;
  menu?: "all";
  selectionStore?: SelectionButtonsProps["store"];
  sourceSortValue?: SortValue;
  store: FileSearch;
}

export const FileActions = Comp(
  ({
    isQueryDisabled = false,
    itemLabel = "files",
    menu,
    selectionStore,
    sourceSortValue,
    store,
  }: FileActionsProps) => {
    const stores = useStores();

    const [isSelectModalOpen, setIsSelectModalOpen] = useState(false);

    const selection = selectionStore ?? store;
    const selectedIds = [...store.selectedIds];
    const hasSelectFirst = !selectionStore;
    const label = Fmt.capitalize(itemLabel);
    const queryReason = isQueryDisabled ? `No ${itemLabel} to select.` : "";
    const selectionReason = selectedIds.length ? "" : `Select ${itemLabel} first.`;

    const handleAddToPlaylist = () =>
      stores.file.runWithoutBooks({
        fileIds: selectedIds,
        run: stores.music.setPlaylistPickerFileIds,
      });

    const handleDelete = () => stores.file.confirmDeleteFiles(selectedIds);

    const handleEditCollections = () => openHomeView({ fileIds: selectedIds, view: "collections" });

    const handleEditTags = () => {
      stores.file.tagsEditor.setFileIds(selectedIds);
      stores.file.tagsEditor.setIsOpen(true);
    };

    const handleExport = () => stores.file.exporter.open(selectedIds);

    const handleFileInfoRefresh = () => stores.file.refreshFiles({ ids: selectedIds });

    const handleMux = () =>
      stores.file.runWithoutBooks({
        fileIds: selectedIds,
        run: (fileIds) => openHomeView({ fileIds, sortValue: sourceSortValue, view: "mux" }),
        withAudiobooks: true,
      });

    const handleTransform = (fnType: "reencode" | "remux" | "splice") =>
      stores.file.runWithoutBooks({
        fileIds: selectedIds,
        run: (fileIds) =>
          openHomeView({ fileIds, fnType, sortValue: sourceSortValue, view: "transformer" }),
      });

    const handleReencode = () => handleTransform("reencode");

    const handleRemux = () => handleTransform("remux");

    const handleSplice = () => handleTransform("splice");

    const handleUnarchive = () => stores.file.unarchiveFiles({ fileIds: selectedIds });

    const handleUpscale = () =>
      openHomeView({
        fileIds: selectedIds,
        fnType: "upscale",
        sortValue: sourceSortValue,
        view: "transformer",
      });

    const reingest = () => handleReingest({ fileIds: selectedIds, store: stores.import.editor });

    const deleteAction: FileAction = {
      icon: "Delete",
      iconProps: { color: colors.custom.red },
      label: "Delete",
      onClick: handleDelete,
      reason: selectionReason,
    };

    const fileActions: FileAction[] = [
      ...(store.isArchived ? [deleteAction] : []),
      {
        icon: store.isArchived ? "Unarchive" : "Archive",
        label: store.isArchived ? "Unarchive" : "Archive",
        onClick: store.isArchived ? handleUnarchive : handleDelete,
        reason: selectionReason,
      },
      { icon: "FileExport", label: "Export", onClick: handleExport, reason: selectionReason },
      { icon: "GetApp", label: "Reingest", onClick: reingest, reason: selectionReason },
      {
        icon: "ContentCut",
        label: "Splice Videos with a Single Timeline",
        onClick: handleSplice,
        reason: selectionReason,
      },
      {
        icon: "AutoMode",
        iconProps: { size: "0.85em" },
        label: "Re-encode Media",
        onClick: handleReencode,
        reason: selectionReason,
      },
      {
        icon: "HighQuality",
        label: "Upscale Images",
        onClick: handleUpscale,
        reason: selectionReason,
      },
      {
        icon: "RotateRight",
        iconProps: { rotation: 240, size: "1.1em" },
        label: "Remux Videos",
        onClick: handleRemux,
        reason: selectionReason,
      },
      { icon: "Layers", label: "Mux Tracks", onClick: handleMux, reason: selectionReason },
      {
        icon: "Refresh",
        iconProps: { rotation: 190, size: "1.1em" },
        label: "Refresh File Info",
        onClick: handleFileInfoRefresh,
        reason: selectionReason,
      },
      {
        icon: "PlaylistAdd",
        label: "Add to Playlist",
        onClick: handleAddToPlaylist,
        reason: selectionReason,
      },
      {
        icon: "Collections",
        label: "Edit Collections",
        onClick: handleEditCollections,
        reason: selectionReason,
      },
      { icon: "Label", label: "Edit Tags", onClick: handleEditTags, reason: selectionReason },
    ];

    const selectFirstAction: FileAction = {
      icon: "Checklist",
      label: `Select First ${label} in Query`,
      onClick: () => setIsSelectModalOpen(true),
      reason: queryReason,
    };

    const selectionActions: FileAction[] = [
      {
        icon: "Deselect",
        label: `Deselect All ${label}`,
        onClick: () => deselectAll({ itemLabel, store: selection, toast }),
        reason: selection.selectedIds.length ? "" : `Select ${itemLabel} first.`,
      },
      {
        icon: "SelectAll",
        label: `Select All ${label} in View`,
        onClick: () => selectAllInView({ itemLabel, store: selection, toast }),
        reason: "",
      },
      ...(hasSelectFirst ? [selectFirstAction] : []),
      {
        icon: "LibraryAddCheck",
        label: `Select All ${label} in Query`,
        onClick: () => selectAllInQuery({ itemLabel, store: selection, toast }),
        reason: queryReason,
      },
    ];

    const menuActions = menu === "all" ? [...fileActions, ...selectionActions] : [];

    return (
      <>
        {menu !== "all" && (
          <>
            {fileActions.map((action) => (
              <MultiActionButton
                key={action.label}
                name={action.icon}
                tooltip={action.label}
                iconProps={action.iconProps}
                onClick={action.onClick}
                disabled={!!action.reason}
              />
            ))}

            <DeselectAllButton itemLabel={itemLabel} store={selection} toast={toast} />

            <SelectAllButton itemLabel={itemLabel} store={selection} toast={toast} />

            {hasSelectFirst && (
              <MultiActionButton
                name={selectFirstAction.icon}
                tooltip={selectFirstAction.label}
                onClick={selectFirstAction.onClick}
                disabled={!!selectFirstAction.reason}
              />
            )}

            <SelectAllInQueryButton
              itemLabel={itemLabel}
              store={selection}
              toast={toast}
              disabled={isQueryDisabled}
            />
          </>
        )}

        {menuActions.length > 0 && (
          <MenuButton
            icon="MoreHoriz"
            tooltip="More Actions"
            size="medium"
            tooltipProps={{ placement: "bottom" }}
            keepMounted={false}
          >
            {(onClose) =>
              menuActions.map((action) => (
                <ListItem
                  key={action.label}
                  text={action.label}
                  icon={action.icon}
                  iconProps={action.iconProps}
                  color={action.reason ? colors.custom.lightGrey : undefined}
                  onClick={() => {
                    onClose();

                    if (action.reason) toast.info(action.reason);
                    else action.onClick();
                  }}
                />
              ))
            }
          </MenuButton>
        )}

        {isSelectModalOpen && (
          <SelectFilesModal
            itemLabel={itemLabel}
            store={store}
            onClose={() => setIsSelectModalOpen(false)}
          />
        )}
      </>
    );
  },
);
