import { Comp, Input, UniformList } from "medior/components";
import { useStores } from "medior/store";
import { Field } from "./field";

/** Each program type's tag label, where {name} is the program's name. */
export const ProgramTagLabels = Comp(() => {
  const stores = useStores();
  const store = stores.home.settings;

  return (
    <Field
      label="Tag Labels"
      description="Each program type's tag label, where {name} is the program's name."
      alignTop
      wide
    >
      <UniformList row flex={1} spacing="0.5rem">
        {store.mediaPrograms.types.map((type) => (
          <ProgramTagLabelInput key={type} type={type} />
        ))}
      </UniformList>
    </Field>
  );
});

interface ProgramTagLabelInputProps {
  type: string;
}

const ProgramTagLabelInput = Comp(({ type }: ProgramTagLabelInputProps) => {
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
