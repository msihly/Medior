import { ipcRenderer } from "electron";
import { useEffect, useState } from "react";
import { Comp, Settings, View, WindowTitleBar } from "medior/components";
import { toast } from "medior/utils/client";
import { SHOTS, ShotStatus } from "medior/utils/common";
import { ShotRow } from "./shots-window/shot-row";

const GROUPS = [...new Set(SHOTS.map(({ group }) => group))];

export const ShotsWindow = Comp(() => {
  const [status, setStatus] = useState<ShotStatus>({ images: [], saved: [] });

  const loadStatus = async () => {
    const res = await ipcRenderer.invoke("getShotStatus");
    if (!res.success) toast.error(res.error);
    else setStatus(res.data);
  };

  useEffect(() => {
    loadStatus();
    window.addEventListener("focus", loadStatus);

    return () => {
      window.removeEventListener("focus", loadStatus);
    };
  }, []);

  return (
    <View column height="100vh" overflow="hidden">
      <WindowTitleBar title="Shots" />

      <View column flex={1} minHeight={0} padding={{ all: "0.5rem" }}>
        <Settings.Section>
          {GROUPS.map((group) => (
            <Settings.Group key={group} title={group}>
              {SHOTS.filter((shot) => shot.group === group).map((shot) => (
                <ShotRow
                  key={shot.name}
                  shot={shot}
                  hasImage={status.images.includes(shot.name)}
                  isSaved={status.saved.includes(shot.name)}
                  onChange={loadStatus}
                />
              ))}
            </Settings.Group>
          ))}
        </Settings.Section>
      </View>
    </View>
  );
});
