import { ReactNode } from "react";
import { IconButton } from "medior/components";
import { DashboardCardDef } from "medior/utils/common";

export interface DashboardCardContentProps {
  card: DashboardCardDef;
}

export interface CardControlsProps {
  children?: ReactNode;
  onConfigure: () => void;
  onOpen?: () => void;
  openTooltip?: string;
}

export const CardControls = ({ children, onConfigure, onOpen, openTooltip }: CardControlsProps) => (
  <>
    {children}

    {onOpen && <IconButton name="OpenInNew" tooltip={openTooltip} onClick={onOpen} />}

    <IconButton name="Settings" tooltip="Configure" onClick={onConfigure} />
  </>
);
