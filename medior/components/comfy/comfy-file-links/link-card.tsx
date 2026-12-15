import type { ComfyJobSchema } from "medior/_generated/server/models";
import { Button, Card, Chip, Comp, FileBase, Text, TooltipWrapper, View } from "medior/components";
import { colors, makeClasses, openHomeView } from "medior/utils/client";
import { ComfyLinkedFile } from "medior/utils/common";
import { openLinkedFile } from "../utils";

interface LinkCardProps {
  link: ComfyJobSchema;
  linkedFiles: { file: ComfyLinkedFile; label: string }[];
}

export const LinkCard = Comp(({ link, linkedFiles }: LinkCardProps) => {
  const { css } = useClasses(null);

  const shownFiles = linkedFiles.filter(({ file }) => file);

  const handleShowJob = () => openHomeView({ jobId: link.momoJobId, view: "comfy" });

  return (
    <Card row align="center" spacing="0.5rem" bgColor={colors.foregroundCard}>
      <View column flex={1} minWidth={0} spacing="0.3rem">
        <Text tooltip={link.name}>{link.name}</Text>

        {shownFiles.length > 0 && (
          <View row spacing="0.3rem" overflow="auto hidden">
            {shownFiles.map(({ file, label }) => (
              <TooltipWrapper key={file.id} tooltip={`${label} · ${file.originalName}`}>
                <View onClick={() => openLinkedFile(file)} className={css.thumb}>
                  <FileBase.Image
                    thumb={file.thumb}
                    fileId={file.id}
                    title={file.originalName}
                    fit="cover"
                    draggable={false}
                  />
                </View>
              </TooltipWrapper>
            ))}
          </View>
        )}
      </View>

      {link.dateDeleted ? (
        <TooltipWrapper tooltip="Deleted from ComfyUI, but its files stay in Medior.">
          <Chip label="Deleted" bgColor={colors.custom.grey} />
        </TooltipWrapper>
      ) : (
        <Button text="Show Job" icon="Visibility" onClick={handleShowJob} />
      )}
    </Card>
  );
});

const useClasses = makeClasses({
  thumb: {
    cursor: "pointer",
    flexShrink: 0,
    height: "3.5rem",
    width: "3.5rem",
    borderRadius: "0.3rem",
    border: `1px solid ${colors.border}`,
    backgroundColor: colors.background,
    overflow: "hidden",
  },
});
