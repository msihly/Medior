import { ReactNode } from "react";
import { Button, Comp, View } from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { StorageInput, StorageInputProps } from "./storage-input";

export interface StorageInputsProps extends Pick<
  StorageInputProps,
  "disabled" | "listKey" | "selectLocation"
> {
  /** Shown after the add button, on its row. */
  children?: ReactNode;
}

export const StorageInputs = Comp(
  ({ children, disabled, listKey, selectLocation }: StorageInputsProps) => {
    const stores = useStores();
    const store = stores.home.settings;

    const handleAdd = async () => {
      const location = await selectLocation(store.db.fileStorage[listKey].at(-1));
      if (location) store.addFileStorageLocation(listKey, location);
    };

    return (
      <View column flex={1} minWidth={0} spacing="0.5rem">
        {store.db.fileStorage[listKey].map((_, index) => (
          <StorageInput {...{ disabled, index, listKey, selectLocation }} key={index} />
        ))}

        <View row align="center" spacing="0.5rem">
          <Button
            text={listKey === "locations" ? "Add Storage" : "Add Mirror"}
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
