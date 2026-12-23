import { useEffect, useRef, useState } from "react";
import { Chip, Comp } from "medior/components";
import { useStores } from "medior/store";
import { Fmt } from "medior/utils/common";
import { rpc } from "medior/utils/server";

export interface FolderSizeProps {
  folderPath: string;
}

export const FolderSize = Comp(({ folderPath }: FolderSizeProps) => {
  const stores = useStores();
  const store = stores.home.settings;

  const [isMeasuring, setIsMeasuring] = useState(false);
  const [size, setSize] = useState<number>(null);

  const requestId = useRef(0);

  useEffect(() => {
    requestId.current++;
    setIsMeasuring(false);
    setSize(null);
  }, [folderPath]);

  useEffect(() => {
    if (folderPath && !store.hasUnsavedChanges) measure();
  }, [folderPath, store.hasUnsavedChanges]);

  const measure = async () => {
    const id = ++requestId.current;

    setIsMeasuring(true);

    try {
      const res = await rpc.getFolderSize({ folderPath });
      if (!res.success) throw new Error(res.error);

      if (id === requestId.current) setSize(res.data);
    } catch (error) {
      console.error(error);
    } finally {
      if (id === requestId.current) setIsMeasuring(false);
    }
  };

  return (
    <Chip
      label={size !== null ? Fmt.bytes(size) : isMeasuring ? "Measuring" : "--"}
      width="6.5rem"
    />
  );
});
