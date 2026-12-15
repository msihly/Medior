import { useEffect, useState } from "react";
import type { ComfyJobSchema } from "medior/_generated/server/models";
import { Comp, Detail, View } from "medior/components";
import { toast } from "medior/utils/client";
import { ComfyLinkedFile } from "medior/utils/common";
import { rpc } from "medior/utils/server";
import { LinkCard } from "./comfy-file-links/link-card";

export interface ComfyFileLinksProps {
  fileId: string;
}

export const ComfyFileLinks = Comp(({ fileId }: ComfyFileLinksProps) => {
  const [files, setFiles] = useState<Record<string, ComfyLinkedFile>>({});
  const [links, setLinks] = useState<ComfyJobSchema[]>([]);

  useEffect(() => {
    let isCancelled = false;

    (async () => {
      const res = await rpc.listFileComfyJobs({ fileId });
      if (isCancelled) return;

      if (!res.success) toast.error(res.error);
      else {
        setFiles(Object.fromEntries(res.data.files.map((file) => [file.id, file])));
        setLinks(res.data.links);
      }
    })();

    return () => {
      isCancelled = true;
    };
  }, [fileId]);

  const madeBy = links.filter((link) =>
    link.outputs.some((output) => String(output.fileId) === fileId),
  );
  const usedIn = links.filter((link) =>
    link.inputs.some((input) => String(input.fileId) === fileId),
  );

  return (
    <>
      {madeBy.length > 0 && (
        <Detail
          label="Generated From"
          value={
            <View column spacing="0.5rem">
              {madeBy.map((link) => (
                <LinkCard
                  key={link.id}
                  link={link}
                  linkedFiles={link.inputs.map((input) => ({
                    file: files[String(input.fileId)],
                    label: input.label,
                  }))}
                />
              ))}
            </View>
          }
        />
      )}

      {usedIn.length > 0 && (
        <Detail
          label="Used In Jobs"
          value={
            <View column spacing="0.5rem">
              {usedIn.map((link) => (
                <LinkCard
                  key={link.id}
                  link={link}
                  linkedFiles={link.outputs
                    .filter((output) => output.fileId)
                    .map((output) => ({
                      file: files[String(output.fileId)],
                      label: output.kind === "stitched" ? "Stitched Video" : "Output",
                    }))}
                />
              ))}
            </View>
          }
        />
      )}
    </>
  );
});
