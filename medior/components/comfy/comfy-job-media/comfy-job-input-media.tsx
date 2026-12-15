import { Chip, Comp, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { ComfyJobInput, MomoJob, MomoMediaReference } from "medior/utils/common";
import { parseComfyInputValue } from "../utils";
import { ComfyInput } from "./comfy-input";
import { LinkedInput } from "./linked-input";
import { MaskInput } from "./mask-input";

const isInputOf = (input: ComfyJobInput, media: MomoMediaReference) => {
  const reference = parseComfyInputValue(input.value);

  return (
    reference.filename === media.filename &&
    reference.subfolder === media.subfolder &&
    reference.type === media.type
  );
};

export interface ComfyJobInputMediaProps {
  job: MomoJob;
}

export const ComfyJobInputMedia = Comp(({ job }: ComfyJobInputMediaProps) => {
  const stores = useStores();
  const library = stores.comfy.library;

  const link = library.links[job.id];
  const hiddenCount = job.summary.media_total - job.summary.media.length;

  const inputs = job.summary.media.map((media) => {
    const input = link?.inputs.find((current) => isInputOf(current, media));
    return { file: input ? library.files[String(input.fileId)] : null, media };
  });
  const fileIds = [...new Set(inputs.filter(({ file }) => file).map(({ file }) => file.id))];

  return (
    <View row align="center" spacing="0.3rem" minHeight="4.5rem" overflow="auto hidden">
      {!job.summary.media.length && !job.mask_preview && (
        <Text preset="sub-text" fontSize="0.9em">
          {"No image or video inputs"}
        </Text>
      )}

      {inputs.map(({ file, media }) =>
        file ? (
          <LinkedInput key={media.node_id} file={file} fileIds={fileIds} media={media} />
        ) : (
          <ComfyInput key={media.node_id} job={job} media={media} />
        ),
      )}

      {hiddenCount > 0 && <Chip label={`+${hiddenCount}`} />}

      {job.mask_preview && <MaskInput job={job} />}
    </View>
  );
});
