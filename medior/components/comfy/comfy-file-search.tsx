import { useEffect } from "react";
import { Comp, FileSearchPanel, TabButton } from "medior/components";
import { useStores } from "medior/store";
import { toast } from "medior/utils/client";

/**
 * The Files view's searches, in their own tabs, whose file cards fill the job's inputs when dropped on them, with the Files view's hotkeys and its file actions in the ⋯ menu.
 * Recent Inputs lists the files jobs took as inputs in their place, until a tab is shown or the filter menu searches.
 */
export const ComfyFileSearch = Comp(() => {
  const stores = useStores();
  const editor = stores.comfy.editor;
  const search = stores.file.shownSearch;

  // Recent Inputs reads the inputs again, so it includes those saved since it last listed them.
  useEffect(() => {
    if (editor.isRecentInputs) showRecentInputs();
  }, []);

  /** Searching from the filter menu shows the Files view's search again in place of Recent Inputs. */
  const handleFilterSearch = async () => {
    editor.setIsRecentInputs(false);
    search.setPageCount(1);

    const res = await search.loadFiltered({ noCache: true, page: 1 });
    if (!res.success) toast.error(res.error);
  };

  const handleRecentInputs = () => {
    if (editor.isRecentInputs) editor.setIsRecentInputs(false);
    else showRecentInputs();
  };

  const showRecentInputs = async () => {
    const res = await editor.loadRecentInputs();
    if (!res.success) toast.error(res.error);
  };

  return (
    <FileSearchPanel
      title="Medior Files"
      store={editor.isRecentInputs ? editor.recentSearch : undefined}
      onFilterSearch={editor.isRecentInputs ? handleFilterSearch : undefined}
      onShowTab={() => editor.setIsRecentInputs(false)}
      headerNode={
        <TabButton
          text="Recent Inputs"
          icon="History"
          onClick={handleRecentInputs}
          isActive={editor.isRecentInputs}
        />
      }
    />
  );
});
