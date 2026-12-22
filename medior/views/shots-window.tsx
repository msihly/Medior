import { ipcRenderer } from "electron";
import { useEffect, useState } from "react";
import { Comp, Settings, View, WindowTitleBar } from "medior/components";
import { makeClasses, toast } from "medior/utils/client";
import { SHOTS, ShotStatus } from "medior/utils/common";
import { ShotCard } from "./shots-window/shot-card";

const GROUPS = [...new Set(SHOTS.map(({ group }) => group))];

export const ShotsWindow = Comp(() => {
  const { css } = useClasses(null);

  const [status, setStatus] = useState<ShotStatus>({ images: {} });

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
        <Settings.Section maxWidth="none">
          {GROUPS.map((group) => (
            <Settings.Group key={group} title={group}>
              <View className={css.cards}>
                {SHOTS.filter((shot) => shot.group === group).map((shot) => (
                  <ShotCard
                    key={shot.name}
                    shot={shot}
                    image={status.images[shot.name]}
                    onChange={loadStatus}
                  />
                ))}
              </View>
            </Settings.Group>
          ))}
        </Settings.Section>
      </View>
    </View>
  );
});

const useClasses = makeClasses({
  cards: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(22rem, 1fr))",
    alignContent: "start",
    gap: "0.5rem",
  },
});
