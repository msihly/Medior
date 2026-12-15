import { useEffect } from "react";
import { Comp, FileSearchPanel, TabButton } from "medior/components";
import { useStores } from "medior/store";
import { toast } from "medior/utils/client";

export const ComfyFileSearch = Comp(() => {
  const stores = useStores();
  const editor = stores.comfy.editor;
  const search = stores.file.shownSearch;

  useEffect(() => {
    if (editor.isRecentInputs) showRecentInputs();
  }, []);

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
