import { shell } from "@electron/remote";
import { ipcRenderer } from "electron";
import fs from "fs/promises";
import { useEffect, useState } from "react";
import { Card, Chip, Comp, Icon, IconButton, Text, TooltipWrapper, View } from "medior/components";
import { formatDate } from "medior/components/drawer/activity-meta";
import { colors, makeClasses, toast } from "medior/utils/client";
import { dayjs, ShotImage, SHOTS } from "medior/utils/common";

interface ShotCardProps {
  image: ShotImage;
  onChange: () => void;
  shot: (typeof SHOTS)[number];
}

export const ShotCard = Comp(({ image, onChange, shot }: ShotCardProps) => {
  const { css } = useClasses(null);

  const [isBusy, setIsBusy] = useState(false);
  const [src, setSrc] = useState<string>(null);

  useEffect(() => {
    if (!image) {
      setSrc(null);
      return;
    }

    let isCancelled = false;
    let url: string = null;

    (async () => {
      try {
        const buffer = await fs.readFile(image.path);
        if (isCancelled) return;

        url = URL.createObjectURL(new Blob([buffer], { type: "image/png" }));
        setSrc(url);
      } catch (error) {
        setSrc(null);
        toast.error(error.message);
      }
    })();

    return () => {
      isCancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [image?.dateModified, image?.path]);

  const sendRequest = async (channel: "captureShot" | "setUpShot") => {
    setIsBusy(true);

    try {
      const res = await ipcRenderer.invoke(channel, { name: shot.name, target: shot.window });
      if (!res.success) throw new Error(res.error);

      onChange();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setIsBusy(false);
    }
  };

  const handleCapture = () => sendRequest("captureShot");

  const handleSetUp = () => sendRequest("setUpShot");

  const handleOpen = async () => {
    const error = await shell.openPath(image.path);
    if (error) toast.error(error);
  };

  return (
    <Card minWidth={0} spacing="0.5rem">
      {src ? (
        <View
          component="img"
          src={src}
          alt={shot.name}
          draggable={false}
          cursor="pointer"
          onClick={handleOpen}
          className={css.image}
        />
      ) : (
        <View column align="center" justify="center" className={css.image}>
          <Icon name="ImageNotSupported" size="3rem" color={colors.custom.grey} />
        </View>
      )}

      <View row align="center" spacing="0.5rem">
        <Text flex={1} minWidth={0} whiteSpace="normal">
          {shot.name}
        </Text>

        <IconButton name="PlayArrow" tooltip="Set Up" onClick={handleSetUp} disabled={isBusy} />

        <IconButton
          name="PhotoCamera"
          tooltip="Capture"
          onClick={handleCapture}
          disabled={isBusy}
        />
      </View>

      <View row align="center" spacing="0.5rem">
        {image ? (
          <TooltipWrapper tooltip={formatDate(image.dateModified)}>
            <Chip label={dayjs(image.dateModified).fromNow()} width="8rem" />
          </TooltipWrapper>
        ) : (
          <Chip label="Missing" bgColor={colors.custom.red} width="8rem" />
        )}
      </View>

      <Text color={colors.custom.lightGrey} fontSize="0.8em" whiteSpace="normal">
        {shot.description}
      </Text>
    </Card>
  );
});

const useClasses = makeClasses({
  image: {
    width: "100%",
    aspectRatio: "16 / 9",
    objectFit: "contain",
    backgroundColor: colors.background,
    border: `1px solid ${colors.border}`,
    borderRadius: "0.3rem",
  },
});
