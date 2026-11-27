import { Card, Comp, FilterChecklist } from "medior/components";
import { useStores } from "medior/store";
import { colors } from "medior/utils/client";
import { ConfigKey } from "medior/utils/server";

export interface ExtColumnProps {
  configKey: ConfigKey;
  label: string;
  options: string[];
}

/** The extensions or codecs of a kind that the setting lists. */
export const ExtColumn = Comp(({ configKey, label, options }: ExtColumnProps) => {
  const stores = useStores();
  const store = stores.home.settings;

  const handleSelected = (selected: string[]) => store.update({ [configKey]: selected });

  return (
    <Card bgColor={colors.foregroundCard} height="100%" minWidth={0} overflow="hidden">
      <FilterChecklist
        label={label}
        options={options.map((ext) => ({ label: ext, value: ext }))}
        selected={store.getConfigByKey<string[]>(configKey) ?? []}
        setSelected={handleSelected}
      />
    </Card>
  );
});
