import { ReactNode } from "react";
import { DashboardSearchType } from "medior/utils/common";

export interface ResultItem {
  card: ReactNode;
  id: string;
  image: { fileId?: string; thumb: { frameHeight?: number; frameWidth?: number; path: string } };
  label: string;
  open: () => Promise<void>;
  row: ReactNode;
  searchType: DashboardSearchType;
}
