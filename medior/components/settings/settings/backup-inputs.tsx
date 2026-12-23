import { ReactNode } from "react";
import { Button, Comp, View } from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { BackupInput, BackupInputProps } from "./backup-input";

export interface BackupInputsProps extends Pick<
  BackupInputProps,
  "disabled" | "listKey" | "selectLocation"
> {
  children?: ReactNode;
}

export const BackupInputs = Comp(
  ({ children, disabled, listKey, selectLocation }: BackupInputsProps) => {
    const stores = useStores();
    const store = stores.home.settings;

    const handleAdd = async () => {
      const location = await selectLocation(store.db.backup[listKey].at(-1));
      if (location) store.addBackupPath(listKey, location);
    };

    return (
      <View column flex={1} minWidth={0} spacing="0.5rem">
        {store.db.backup[listKey].map((_, index) => (
          <BackupInput {...{ disabled, index, listKey, selectLocation }} key={index} />
        ))}

        <View row align="center" spacing="0.5rem">
          <Button
            text={listKey === "destinations" ? "Add Destination" : "Add Folder"}
            icon="Add"
            onClick={handleAdd}
            disabled={disabled}
            colorOnHover={colors.custom.blue}
          />

          {children}
        </View>
      </View>
    );
  },
);
