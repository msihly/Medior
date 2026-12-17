import { ReactNode, useContext } from "react";
import { DashboardEditingContext, IconButton } from "medior/components";
import { DashboardCardDef } from "medior/utils/common";

export interface DashboardCardContentProps {
  card: DashboardCardDef;
}

export interface CardControlsProps {
  children?: ReactNode;
  onConfigure: () => void;
}

export const CardControls = ({ children, onConfigure }: CardControlsProps) => {
  const isEditing = useContext(DashboardEditingContext);

  return (
    <>
      {children}

      {isEditing && <IconButton name="Settings" tooltip="Configure" onClick={onConfigure} />}
    </>
  );
};
