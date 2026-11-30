import { ipcRenderer } from "electron";
import { ReactNode, useEffect } from "react";
import { ServerStatusSync, WindowTitleBar } from "medior/components";
import { useStores } from "medior/store";
import { persistStatusNotification } from "medior/utils/client";
import { Config, getConfig, setConfig, setupRpc, socket } from "medior/utils/server";

export interface RuntimeSyncProps {
  children: ReactNode;
}

export const RuntimeSync = ({ children }: RuntimeSyncProps) => {
  const stores = useStores();

  useEffect(() => {
    const handleConfigUpdated = (_, config: Config) => {
      const previousConfig = getConfig();

      setConfig(config);
      stores.applyConfig(config, previousConfig);

      if (previousConfig.ports.server !== config.ports.server) setupRpc();

      if (previousConfig.ports.socket !== config.ports.socket) socket.reconnect();
    };

    ipcRenderer.on("config-updated", handleConfigUpdated);

    return () => {
      ipcRenderer.off("config-updated", handleConfigUpdated);
    };
  }, []);

  return (
    <ServerStatusSync
      appName="Medior"
      header={<WindowTitleBar title="Medior" />}
      ipcRenderer={ipcRenderer}
      onStatusMessage={persistStatusNotification}
      restartInstruction="Close Medior and restart it."
    >
      {children}
    </ServerStatusSync>
  );
};
