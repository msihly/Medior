import { Comp, FileBase, Icon, TooltipWrapper, View } from "medior/components";
import { colors, makeClasses } from "medior/utils/client";
import { ComfyLinkedFile, MomoJobMedia } from "medior/utils/common";
import { openLinkedFile } from "../utils";

interface LinkedInputProps {
  file: ComfyLinkedFile;
  fileIds: string[];
  media: MomoJobMedia;
}

export const LinkedInput = Comp(({ file, fileIds, media }: LinkedInputProps) => {
  const { css } = useInputClasses(null);

  return (
    <TooltipWrapper tooltip={`${media.label} · ${file.originalName}`}>
      <View position="relative" flex="none" onDoubleClick={() => openLinkedFile(file, fileIds)}>
        <FileBase.Image
          thumb={file.thumb}
          fileId={file.id}
          title={file.originalName}
          fit="cover"
          draggable={false}
          className={css.input}
        />

        {media.kind === "video" && (
          <Icon name="PlayArrow" color={colors.custom.white} className={css.videoMark} />
        )}
      </View>
    </TooltipWrapper>
  );
});

export const useInputClasses = makeClasses({
  input: {
    cursor: "pointer",
    height: "4.5rem",
    width: "4.5rem",
    objectFit: "cover",
    borderRadius: "0.3rem",
    border: `1px solid ${colors.border}`,
    backgroundColor: colors.background,
    overflow: "hidden",
  },
  videoMark: {
    position: "absolute",
    bottom: "0.2rem",
    left: "0.2rem",
    backgroundColor: colors.overlay,
    borderRadius: "0.2rem",
  },
});
