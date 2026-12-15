import { Comp, Input } from "medior/components";
import { useStores } from "medior/store";

interface ProgramTagLabelInputProps {
  type: string;
}

export const ProgramTagLabelInput = Comp(({ type }: ProgramTagLabelInputProps) => {
  const stores = useStores();
  const store = stores.home.settings;

  const labels = store.mediaPrograms.cast.programTagLabels;

  const handleLabel = (label: string) =>
    store.update({
      mediaPrograms: {
        cast: { ...store.mediaPrograms.cast, programTagLabels: { ...labels, [type]: label } },
      },
    });

  return (
    <Input header={type} value={labels[type] ?? ""} setValue={handleLabel} placeholder="{name}" />
  );
});
