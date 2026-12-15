import { useState } from "react";
import { Comp, Icon, IconButton, Text, TooltipWrapper, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, makeClasses, toast } from "medior/utils/client";
import { MomoJob, MomoJobMedia } from "medior/utils/common";
import { useComfyMedia } from "../hooks";
import { openComfyFile } from "../utils";
import { useInputClasses } from "./linked-input";

interface ComfyInputProps {
  job: MomoJob;
  media: MomoJobMedia;
}

export const ComfyInput = Comp(({ job, media }: ComfyInputProps) => {
  const stores = useStores();

  const { css } = useClasses(null);
  const { css: inputCss } = useInputClasses(null);

  const [isImporting, setIsImporting] = useState(false);

  const thumbnail = useComfyMedia(media.url, !!media.url);

  const handleImport = async () => {
    setIsImporting(true);
    const res = await stores.comfy.importInput({ job, media });
    setIsImporting(false);

    if (!res.success) toast.error(res.error);
  };

  const handleOpen = () => {
    if (!media.released) openComfyFile({ jobId: job.id, media, version: job.updated_at });
  };

  return (
    <View position="relative" flex="none">
      <TooltipWrapper
        tooltip={`${media.label} · ${media.filename} · ${media.released ? "In Medior" : "Not in Medior"}`}
      >
        <View position="relative" flex="none" onDoubleClick={handleOpen}>
          {thumbnail.path ? (
            <View
              component="img"
              src={thumbnail.path}
              alt={media.label}
              draggable={false}
              className={inputCss.input}
            />
          ) : (
            <View column justify="center" align="center" className={inputCss.input}>
              <Text preset="sub-text" whiteSpace="normal" textAlign="center">
                {thumbnail.isPending ? "Thumbnail pending" : media.filename}
              </Text>
            </View>
          )}

          {media.kind === "video" && (
            <Icon name="PlayArrow" color={colors.custom.white} className={inputCss.videoMark} />
          )}
        </View>
      </TooltipWrapper>

      {!media.released && (
        <IconButton
          name="Download"
          tooltip={isImporting ? "Saving to Medior…" : "Save to Medior"}
          onClick={handleImport}
          disabled={isImporting}
          padding={{ all: "0.1rem" }}
          iconProps={{ color: colors.custom.orange, size: "1rem" }}
          className={css.saveButton}
        />
      )}
    </View>
  );
});

const useClasses = makeClasses({
  saveButton: {
    position: "absolute",
    top: "0.2rem",
    right: "0.2rem",
    backgroundColor: colors.overlay,
    borderRadius: "0.2rem",
  },
});
