import { Comp, FileBase, Icon, IconButton, Text, TooltipWrapper, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, makeClasses } from "medior/utils/client";

interface PresetImageProps {
  count: number;
  fileId: string;
  index: number;
  onMove: (index: number, offset: number) => void;
}

export const PresetImage = Comp(({ count, fileId, index, onMove }: PresetImageProps) => {
  const stores = useStores();

  const { css } = useClasses(null);

  const file = stores.comfy.library.files[fileId];
  const label = `Picture ${index + 1}`;

  return (
    <View column align="center" spacing="0.2rem">
      <TooltipWrapper tooltip={file ? `${label} · ${file.originalName}` : label}>
        <View className={css.thumb}>
          {file ? (
            <FileBase.Image
              thumb={file.thumb}
              fileId={file.id}
              title={file.originalName}
              fit="cover"
              draggable={false}
            />
          ) : (
            <View column justify="center" align="center" height="100%">
              <Icon name="Image" color={colors.custom.grey} />
            </View>
          )}
        </View>
      </TooltipWrapper>

      <View row align="center">
        <IconButton
          name="ChevronLeft"
          tooltip="Move Earlier"
          onClick={() => onMove(index, -1)}
          disabled={index === 0}
          padding={{ all: "0.1rem" }}
        />

        <Text preset="sub-text" fontSize="0.8em">
          {label}
        </Text>

        <IconButton
          name="ChevronRight"
          tooltip="Move Later"
          onClick={() => onMove(index, 1)}
          disabled={index === count - 1}
          padding={{ all: "0.1rem" }}
        />
      </View>
    </View>
  );
});

const useClasses = makeClasses({
  thumb: {
    flexShrink: 0,
    height: "3.5rem",
    width: "3.5rem",
    borderRadius: "0.3rem",
    border: `1px solid ${colors.border}`,
    backgroundColor: colors.background,
    overflow: "hidden",
  },
});
