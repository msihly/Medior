import { Comp, Icon, IconName, Text, View } from "medior/components";
import { colors, CssColor } from "medior/utils/client";
import { getPaletteColorName, TagDictionaryField, TagDictionaryValue } from "medior/utils/common";

const formatValue = (field: TagDictionaryField, value: TagDictionaryValue) => {
  if (value == null || (Array.isArray(value) && !value.length)) return "None";
  else if (Array.isArray(value)) return value.join(", ");
  else if (field === "color") return getPaletteColorName(String(value)) ?? String(value);
  else if (field === "inheritable") return value ? "Yes" : "No";
  else return String(value);
};

export interface DictionaryDiffValueProps {
  field: TagDictionaryField;
  value: TagDictionaryValue;
}

export const DictionaryDiffValue = Comp(({ field, value }: DictionaryDiffValueProps) => {
  const hasValue = value != null && !(Array.isArray(value) && !value.length);
  const text = formatValue(field, value);

  return (
    <View row flex={1} align="center" minWidth={0} spacing="0.3rem">
      {hasValue && field === "color" && <Icon name="Circle" color={value as CssColor} size="1em" />}

      {hasValue && field === "icon" && <Icon name={value as IconName} size="1.2em" />}

      <Text color={hasValue ? colors.custom.white : colors.custom.lightGrey} whiteSpace="normal">
        {text}
      </Text>
    </View>
  );
});
