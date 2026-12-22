import { ColorPicker, Comp, HOME_TABS, Icon, IconButton, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, derefMobx } from "medior/utils/client";
import { getHomeTabs, HomeTabConfig } from "medior/utils/common";
import { ConfigKey } from "medior/utils/server";
import { Checkbox } from "./checkbox";

const CONFIG_KEY = "general.tabs" as ConfigKey;

export const HomeTabs = Comp(() => {
  const stores = useStores();
  const store = stores.home.settings;

  const tabs = getHomeTabs(derefMobx(store.general.tabs));

  const moveTab = (index: number, offset: number) => {
    const next = [...tabs];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    store.update({ [CONFIG_KEY]: next });
  };

  const updateTab = (index: number, changes: Partial<HomeTabConfig>) =>
    store.update({
      [CONFIG_KEY]: tabs.map((tab, i) => (i === index ? { ...tab, ...changes } : tab)),
    });

  return (
    <View row>
      <View column spacing="0.3rem">
        {tabs.map((tab, index) => (
          <View key={tab.view} row align="center" spacing="0.5rem">
            <IconButton
              name="ArrowUpward"
              onClick={() => moveTab(index, -1)}
              disabled={index === 0}
            />

            <IconButton
              name="ArrowDownward"
              onClick={() => moveTab(index, 1)}
              disabled={index === tabs.length - 1}
            />

            <Checkbox
              configKey={CONFIG_KEY}
              checked={tab.isShown}
              setChecked={(isShown) => updateTab(index, { isShown })}
              disabled={tab.view === "settings"}
            />

            <Icon name={HOME_TABS[tab.view].icon} color={tab.color ?? undefined} />

            <Text flex={1}>{HOME_TABS[tab.view].label}</Text>

            <ColorPicker
              value={tab.color}
              setValue={(color) => updateTab(index, { color })}
              swatches={colors.swatches}
            />
          </View>
        ))}
      </View>
    </View>
  );
});
