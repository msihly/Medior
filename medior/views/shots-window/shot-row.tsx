import { ipcRenderer } from "electron";
import { useState } from "react";
import { Chip, Comp, IconButton, Text, View } from "medior/components";
import { colors, toast } from "medior/utils/client";
import { SHOTS } from "medior/utils/common";
import { SHOT_SETUPS } from "../common/shot-setups";

interface ShotRowProps {
  hasImage: boolean;
  isSaved: boolean;
  onChange: () => void;
  shot: (typeof SHOTS)[number];
}

export const ShotRow = Comp(({ hasImage, isSaved, onChange, shot }: ShotRowProps) => {
  const [isBusy, setIsBusy] = useState(false);

  const canSave = !!SHOT_SETUPS[shot.name].save;

  const sendRequest = async (channel: "saveShot" | "setUpShot") => {
    setIsBusy(true);

    const res = await ipcRenderer.invoke(channel, { name: shot.name, target: shot.window });
    if (!res.success) toast.error(res.error);
    else onChange();

    setIsBusy(false);
  };

  const handleSave = () => sendRequest("saveShot");

  const handleSetUp = () => sendRequest("setUpShot");

  return (
    <View column spacing="0.2rem">
      <View row align="center" spacing="0.5rem">
        <Text flex={1} minWidth={0}>
          {shot.name}
        </Text>

        <Chip
          label={hasImage ? "Present" : "Missing"}
          bgColor={hasImage ? colors.custom.green : colors.custom.red}
          width="5rem"
        />

        {canSave && (
          <Chip
            label={isSaved ? "Saved" : "Not Saved"}
            bgColor={isSaved ? colors.custom.blue : undefined}
            width="6rem"
          />
        )}

        <IconButton name="PlayArrow" tooltip="Set Up" onClick={handleSetUp} disabled={isBusy} />

        <IconButton name="Save" tooltip="Save" onClick={handleSave} disabled={isBusy || !canSave} />
      </View>

      {"step" in shot && (
        <Text color={colors.custom.lightGrey} fontSize="0.8em">
          {shot.step}
        </Text>
      )}
    </View>
  );
});
