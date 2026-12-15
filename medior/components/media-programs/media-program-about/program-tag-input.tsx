import { Comp, TagInput, useTagOption } from "medior/components";
import { TagOption, useStores } from "medior/store";
import { toast } from "medior/utils/client";
import { getConfig } from "medior/utils/server";

export const ProgramTagInput = Comp(() => {
  const stores = useStores();
  const store = stores.mediaProgram.editor;

  const [tag] = useTagOption(store.program.tagId ?? null);

  const { programCategoryId } = getConfig().mediaPrograms.cast;

  const handleChange = async (tags: TagOption[]) => {
    const res = await stores.mediaProgram.setMediaProgramTag({
      id: store.program.id,
      tagId: tags[0]?.id ?? null,
    });
    if (!res.success) toast.error(res.error);
  };

  return (
    <TagInput
      value={tag ? [tag] : []}
      onChange={handleChange}
      createParentIds={programCategoryId ? [programCategoryId] : undefined}
      hasCreate
      single
      width="100%"
    />
  );
});
