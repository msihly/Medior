import { ReactNode } from "react";
import { Comp, ContextMenu, getContinueMenuItem, getWatchStatusMeta } from "medior/components";
import { getRatingMenuItems } from "medior/components/buttons/rating-option-row";
import { MediaProgram, MediaProgramSearch, useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { MEDIA_PROGRAM_WATCH_STATUSES, MediaProgramWatchStatus } from "medior/utils/common";

export interface MediaProgramContextMenuProps {
  children: ReactNode;
  onOpen: () => void;
  program: MediaProgram;
  search: MediaProgramSearch;
}

export const MediaProgramContextMenu = Comp(
  ({ children, onOpen, program, search }: MediaProgramContextMenuProps) => {
    const stores = useStores();
    const store = stores.mediaProgram;

    const continuePoint = search.getContinuePoint(program);

    const handleDelete = () => {
      store.setIdsForConfirmDelete([program.id]);
      store.setIsConfirmDeleteOpen(true);
    };

    const handleMatchMeta = () => store.setMetaMatchProgramId(program.id);

    const handleRating = async (rating: number) => {
      const res = await store.updateMediaProgram({ id: program.id, updates: { rating } });
      if (!res.success) toast.error(res.error);
    };

    const handleRefreshMeta = async () => {
      const res = await store.regenMediaProgramMeta([program.id]);
      if (!res.success) toast.error(res.error);
    };

    const handleWatchStatus = async (watchStatus: MediaProgramWatchStatus) => {
      const res = await store.updateMediaProgram({ id: program.id, updates: { watchStatus } });
      if (!res.success) toast.error(res.error);
    };

    return (
      <ContextMenu
        id={program.id}
        menuItems={[
          getContinueMenuItem(continuePoint, program.episodeIds),
          { icon: "Edit", label: "Open", onClick: onOpen },
          {
            icon: "Visibility",
            label: "Watch Status",
            subItems: MEDIA_PROGRAM_WATCH_STATUSES.map(({ label, value }) => ({
              icon: value === program.watchStatus ? "CheckCircle" : "Circle",
              iconProps: { color: getWatchStatusMeta(value, false).bgColor },
              label,
              onClick: () => handleWatchStatus(value),
            })),
          },
          {
            icon: "Star",
            label: "Rate",
            subItems: getRatingMenuItems(stores.home.settings.file.ratingDisplay, handleRating),
          },
          { icon: "TravelExplore", label: "Match Metadata", onClick: handleMatchMeta },
          { icon: "Refresh", label: "Refresh Metadata", onClick: handleRefreshMeta },
          { color: colors.custom.red, icon: "Delete", label: "Delete", onClick: handleDelete },
        ]}
      >
        {children}
      </ContextMenu>
    );
  },
);
