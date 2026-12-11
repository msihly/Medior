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

/** An action of the shared set, shown as a button or as an item of the ⋯ menu. */
interface FileAction {
  icon: IconName;
  iconProps?: Partial<IconProps>;
  label: string;
  onClick: () => void;
  /** Why the action can't run now, which disables its button and dims its menu item, which says it when clicked; empty while it can. */
  reason: string;
}

export interface FileActionsProps {
  /** Disables the selections of the whole query, such as for a search other than the Files view's with no results. */
  isQueryDisabled?: boolean;
  /** Plural name of the selectable items, such as "tracks". */
  itemLabel?: string;
  /** Which actions show in the ⋯ menu at the far right instead of as buttons: every one, for views that don't act on files, or only Select First Files. */
  menu?: "all" | "selectFirst";
  /** The selection the selection actions change, when it isn't the file search's, such as a program's episodes, which Select First Files doesn't take. */
  selectionStore?: SelectionButtonsProps["store"];
  /** The Files view's sort, which video transforms keep for their files. */
  sourceSortValue?: SortValue;
  store: FileSearch;
}

/**
 * The shared actions of a file search, in the same order in every view: those on its selected files, such as archiving, transforms, tags, and export, then the selection actions.
 * Each view shows them as buttons, and those it moves into the ⋯ menu at the far right keep their order there.
 */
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

    const handleAddToPlaylist = () => stores.music.setPlaylistPickerFileIds(selectedIds);

    const handleDelete = () => stores.file.confirmDeleteFiles(selectedIds);

    // Carousels show these in Find Similar, so the views they open show in the main window.
    const handleEditCollections = () => openHomeView({ fileIds: selectedIds, view: "collections" });

    const handleEditTags = () => {
      stores.file.tagsEditor.setFileIds(selectedIds);
      stores.file.tagsEditor.setIsOpen(true);
    };

    const handleExport = () => stores.file.exporter.open(selectedIds);

    const handleFileInfoRefresh = () => stores.file.refreshFiles({ ids: selectedIds });

    // Muxing pairs source sets with the files in the view's order.
    const handleMux = () =>
      openHomeView({ fileIds: selectedIds, sortValue: sourceSortValue, view: "mux" });

    const handleReencode = () =>
      openHomeView({
        fileIds: selectedIds,
        fnType: "reencode",
        sortValue: sourceSortValue,
        view: "transformer",
      });

    const handleRemux = () =>
      openHomeView({
        fileIds: selectedIds,
        fnType: "remux",
        sortValue: sourceSortValue,
        view: "transformer",
      });

    // Without shared timestamps, each selected video is spliced by its own single timeline.
    const handleSplice = () =>
      openHomeView({
        fileIds: selectedIds,
        fnType: "splice",
        sortValue: sourceSortValue,
        view: "transformer",
      });

    const handleUnarchive = () => stores.file.unarchiveFiles({ fileIds: selectedIds });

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

    // The selection buttons' own tooltips name them in the menu.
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

    const menuActions =
      menu === "all"
        ? [...fileActions, ...selectionActions]
        : menu === "selectFirst" && hasSelectFirst
          ? [selectFirstAction]
          : [];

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

            {hasSelectFirst && menu !== "selectFirst" && (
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
