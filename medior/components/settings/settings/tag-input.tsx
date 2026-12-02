import { Comp, TagInput as TagInputBase, useTagOption } from "medior/components";
import { TagOption, useStores } from "medior/store";
import { CSS } from "medior/utils/client";
import { ConfigKey } from "medior/utils/server";

export interface TagInputProps {
  configKey: ConfigKey;
  width?: CSS["width"];
}

/** Picks the one tag a setting holds the ID of. */
export const TagInput = Comp(({ configKey, width = "16rem" }: TagInputProps) => {
  const stores = useStores();
  const store = stores.home.settings;

  const [tag, setTag] = useTagOption(store.getConfigByKey<string>(configKey) || null);

  const handleChange = (tags: TagOption[]) => {
    setTag(tags[0] ?? null);
    store.update({ [configKey]: tags[0]?.id ?? "" });
  };

  return (
    <TagInputBase
      value={tag ? [tag] : []}
      onChange={handleChange}
      hasEditor={false}
      single
      width={width}
    />
  );
});
