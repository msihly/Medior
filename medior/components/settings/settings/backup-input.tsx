import { Comp, IconButton, Input, View } from "medior/components";
import { BackupListKey, useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { DiskStatus } from "./disk-status";
import { StorageInputProps } from "./storage-input";

export interface BackupInputProps extends Pick<
  StorageInputProps,
  "disabled" | "index" | "selectLocation"
> {
  listKey: BackupListKey;
}

export const BackupInput = Comp(
  ({ disabled, index, listKey, selectLocation }: BackupInputProps) => {
    const stores = useStores();
    const store = stores.home.settings;

    const value = store.db.backup[listKey][index];

    const handleDelete = () => store.removeBackupPath(listKey, index);

    const handleLocationClick = async (event: React.MouseEvent) => {
      event.preventDefault();

      const location = await selectLocation(value);
      if (location) setValue(location);
    };

    const setValue = (val: string) => store.setBackupPath(listKey, index, val);

    return (
      <View row align="center" spacing="0.5rem">
        <Input
          value={value}
          setValue={setValue}
          onClick={handleLocationClick}
          disabled={disabled}
          flex={1}
        />

        {listKey === "destinations" && <DiskStatus diskPath={value} />}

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
