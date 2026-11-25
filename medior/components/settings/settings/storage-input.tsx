import { Comp, IconButton, Input, InputProps, View } from "medior/components";
import { StorageListKey, useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { rpc } from "medior/utils/server";
import { DiskStatus } from "./disk-status";

export interface StorageInputProps extends Omit<InputProps, "setValue" | "value"> {
  index: number;
  listKey: StorageListKey;
  selectLocation: (defaultPath?: string) => Promise<string | undefined>;
}

export const StorageInput = Comp(
  ({ disabled, index, listKey, selectLocation, ...props }: StorageInputProps) => {
    const stores = useStores();
    const store = stores.home.settings;

    const locations = store.db.fileStorage[listKey];
    const value = locations[index];
    // A waiting move continues from here, so only a running swap or move holds it.
    const isRelocationRunning =
      stores.home.getActiveOperation("storageRelocation")?.status === "RUNNING";

    const decrementIndex = () => store.setFileStorageIndex(listKey, index, index - 1);

    const handleLocationClick = async (event: React.MouseEvent) => {
      event.preventDefault();

      const location = await selectLocation(value);
      if (location) setLocationValue(location);
    };

    const handleDelete = () => store.removeFileStorageLocation(listKey, index);

    /** Points the location's records at the same files in a chosen folder, such as a copy on another drive. */
    const handleMove = async () => {
      const to = await selectLocation(value);
      if (!to) return;

      const res = await rpc.moveStorageLocation({ fromLocation: value, toLocation: to });
      if (!res.success) toast.error(res.error);
      else toast.success("Storage move started");
    };

    const incrementIndex = () => store.setFileStorageIndex(listKey, index, index + 1);

    const setLocationValue = (val: string) => store.setFileStorageLocation(listKey, index, val);

    return (
      <View row align="center" spacing="0.5rem">
        <IconButton
          name="ArrowUpward"
          onClick={decrementIndex}
          disabled={disabled || index === 0}
        />

        <IconButton
          name="ArrowDownward"
          onClick={incrementIndex}
          disabled={disabled || index === locations.length - 1}
        />

        <Input
          value={value}
          setValue={setLocationValue}
          onClick={handleLocationClick}
          disabled={disabled}
          flex={1}
          {...props}
        />

        <DiskStatus diskPath={value} threshold={store.db.fileStorage.threshold} />

        {listKey === "locations" && (
          <IconButton
            name="DriveFileMove"
            onClick={handleMove}
            disabled={isRelocationRunning || store.hasUnsavedChanges}
            tooltip="Move to another folder"
          />
        )}

        <IconButton
          name="Delete"
          onClick={handleDelete}
          disabled={disabled}
          iconProps={{ color: colors.custom.red }}
        />
      </View>
    );
  },
);
