import { chunkArray } from "medior/utils/common";
import { rpc } from "medior/utils/server";

export const listFileNames = async (fileIds: string[]) => {
  const fileNames = new Map<string, string>();

  for (const chunk of chunkArray(fileIds, 1000)) {
    const res = await rpc.listFileReingestMetadata({ fileIds: chunk });
    if (!res.success) throw new Error(res.error);

    for (const file of res.data) fileNames.set(file.id, file.originalName);
  }

  return fileNames;
};
