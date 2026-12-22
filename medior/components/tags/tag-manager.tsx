import { Button, Comp, JobProgress, LoadingOverlay, Modal, TabContainer } from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { CategoriesTab } from "./tag-manager/categories-tab";
import { TagsTab } from "./tag-manager/tags-tab";

export const TagManager = Comp(() => {
  const stores = useStores();
  const manager = stores.tag.manager;

  const isJobShown =
    !!manager.job && manager.job.type !== "importTagDictionary" && !manager.isJobMinimized;

  const handleCreate = async () => {
    if (manager.tab === "tags") stores.tag.editor.setIsOpen(true);
    else {
      const res = await stores.tag.categoryEditor.open();
      if (!res.success) toast.error(res.error);
    }
  };

  const handleMinimize = () => manager.setIsJobMinimized(true);

  const handleTabChange = (tab: string) => manager.setTab(tab === "1" ? "categories" : "tags");

  return (
    <>
      <LoadingOverlay
        isLoading={manager.isLoading || isJobShown}
        sub={isJobShown && <JobProgress job={manager.job} onMinimize={handleMinimize} />}
      />

      <Modal.Content dividers={false} overflow="hidden" padding={{ all: 0 }}>
        <TabContainer
          activeTab={manager.tab === "categories" ? "1" : "0"}
          color={colors.background}
          onTabChange={handleTabChange}
          viewProps={{ flex: 1, height: "auto", overflow: "hidden" }}
          tabs={[
            { content: <TagsTab />, keepMounted: true, label: "Tags" },
            { content: <CategoriesTab />, label: "Categories" },
          ]}
        />
      </Modal.Content>

      <Modal.Footer>
        <Button text="Create" icon="Add" onClick={handleCreate} colorOnHover={colors.custom.blue} />
      </Modal.Footer>
    </>
  );
});
