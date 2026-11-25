import { Comp, IconButton, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { ConfigKey } from "medior/utils/server";
import { DiskStatus } from "./disk-status";
import { Input } from "./input";
import { StorageInputProps } from "./storage-input";

export interface FolderInputProps extends Pick<StorageInputProps, "selectLocation"> {
  /** Names what clearing the folder does, on the clear button. */
  clearTooltip: string;
  configKey: ConfigKey;
  /** Shown in place of the drive's status while no folder is set. */
  emptyText: string;
}

/** A folder setting that can be left empty, with its drive's status. */
export const FolderInput = Comp(
  ({ clearTooltip, configKey, emptyText, selectLocation }: FolderInputProps) => {
    const stores = useStores();
    const store = stores.home.settings;

    const value = store.getConfigByKey<string>(configKey);

    const handleClear = () => store.update({ [configKey]: "" });

    const handleLocationClick = async (event: React.MouseEvent) => {
      event.preventDefault();

      const location = await selectLocation(value);
      if (location) store.update({ [configKey]: location });
    };

    return (
      <View row flex={1} align="center" minWidth={0} spacing="0.5rem">
        <Input configKey={configKey} onClick={handleLocationClick} flex={1} />

        {value ? (
          <DiskStatus diskPath={value} />
        ) : (
          <View row align="center" width="17rem">
            <Text color={colors.custom.lightGrey}>{emptyText}</Text>
          </View>
        )}

        <IconButton name="Close" onClick={handleClear} disabled={!value} tooltip={clearTooltip} />
      </View>
    );
  },
);
