import { Comp, FilterChecklist } from "medior/components";
import { AudioCodec, AudioExt, ImageExt, VideoCodec, VideoExt } from "medior/utils/common";

export interface ExtColumnProps {
  configTypes: (AudioCodec | AudioExt | ImageExt | VideoCodec | VideoExt)[];
  label: string;
  /** Each type's checked state, which `setSelected` merges into. */
  selected: Record<string, boolean>;
  setSelected: (selected: Record<string, boolean>) => void;
}

/** The file filter's checklist of the configured extensions or codecs of a kind. */
export const ExtColumn = Comp(({ configTypes, label, selected, setSelected }: ExtColumnProps) => {
  const handleSelected = (values: string[]) =>
    setSelected(Object.fromEntries(configTypes.map((type) => [type, values.includes(type)])));

  return (
    <FilterChecklist
      label={label}
      options={configTypes.map((type) => ({ label: type, value: type }))}
      selected={configTypes.filter((type) => selected[type])}
      setSelected={handleSelected}
    />
  );
});
