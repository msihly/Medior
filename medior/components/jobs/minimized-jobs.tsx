import type { JobState, JobType } from "medior/server/database";
import { Card, Comp, JobProgress, RepairProgress, View } from "medior/components";
import { useStores } from "medior/store";
import { makeClasses } from "medior/utils/client";

/**
 * Operations running in the background, stacked in the corner while their modals or tabs are hidden. Operations started in another window, or before a reload, can only be stopped from here.
 */
export const MinimizedJobs = Comp(() => {
  const stores = useStores();
  const file = stores.file;
  const repair = stores.home.settings.repair;
  const titleTranslation = stores.mediaProgram.titleTranslation;

  const { css } = useClasses(null);

  const fileActionView = {
    isShown: !file.isActionMinimized,
    jobId: file.actionJobId,
    restore: () => file.setIsActionMinimized(false),
  };
  // Exports, ComfyUI imports, and tag linking run only from here once started, with nothing to restore.
  const backgroundView = { isShown: false, jobId: null, restore: null };
  const tagManagerView = {
    isShown: stores.home.view === "tags",
    jobId: stores.tag.manager.jobId,
    restore: () => stores.home.openView("tags"),
  };
  const views: Record<JobType, { isShown: boolean; jobId: string; restore: () => void }> = {
    copyFiles: backgroundView,
    deleteFiles: fileActionView,
    deleteTags: tagManagerView,
    importComfyFiles: backgroundView,
    linkMediaProgramTags: backgroundView,
    linkMusicArtistTags: backgroundView,
    mergeDuplicates: {
      isShown: stores.home.view === "duplicates",
      jobId: file.lowerResolution.archiveJobId,
      restore: () => stores.home.openView("duplicates"),
    },
    moveFilesBack: backgroundView,
    refreshFiles: {
      isShown: file.isRefreshOpen && !file.isRefreshMinimized,
      jobId: file.refreshJobId,
      restore: () => {
        file.setIsRefreshMinimized(false);
        file.setIsRefreshOpen(true);
      },
    },
    regenerateTagRegEx: tagManagerView,
    transcribeFiles: {
      isShown: file.isTranscriptionOpen && !file.isTranscriptionMinimized,
      jobId: file.transcriptionJobId,
      restore: () => {
        file.setIsTranscriptionMinimized(false);
        file.setIsTranscriptionOpen(true);
      },
    },
    translateEpisodeTitles: {
      isShown: titleTranslation.isOpen && !titleTranslation.isMinimized,
      jobId: titleTranslation.jobId,
      restore: () => titleTranslation.setIsMinimized(false),
    },
    translateFiles: {
      isShown: file.translation.isOpen && !file.translation.isMinimized,
      jobId: file.translation.jobId,
      restore: () => file.translation.setIsMinimized(false),
    },
    unarchiveFiles: fileActionView,
  };

  const getRestore = (job: JobState) =>
    views[job.type].jobId === job.id ? views[job.type].restore : undefined;

  const jobs = stores.home.jobs.filter(
    (job) => views[job.type].jobId !== job.id || !views[job.type].isShown,
  );
  // A finished repair stays here until restored, so its log can still be read.
  const isRepairShown = repair.isOpen && repair.isMinimized;

  if (!jobs.length && !isRepairShown) return null;

  return (
    <View column position="fixed" className={css.root} spacing="0.5rem" width="24rem">
      {isRepairShown && (
        <Card elevated width="100%">
          <RepairProgress />
        </Card>
      )}

      {jobs.map((job) => (
        <Card key={job.id} elevated width="100%">
          <JobProgress job={job} onRestore={getRestore(job)} />
        </Card>
      ))}
    </View>
  );
});

const useClasses = makeClasses({
  root: {
    bottom: "1rem",
    right: "1rem",
    zIndex: 1400,
  },
});
