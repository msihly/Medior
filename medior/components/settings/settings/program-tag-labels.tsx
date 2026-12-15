import { Comp, Field, UniformList } from "medior/components";
import { useStores } from "medior/store";
import { ProgramTagLabelInput } from "./program-tag-labels/program-tag-label-input";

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
