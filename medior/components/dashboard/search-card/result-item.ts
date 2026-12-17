import { ReactNode } from "react";
import { DashboardSearchType } from "medior/utils/common";

export interface ResultItem {
  card: ReactNode;
  id: string;
  row: ReactNode;
  searchType: DashboardSearchType;
}
