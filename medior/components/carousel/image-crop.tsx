import { useEffect, useRef, useState } from "react";
import {
  Button,
  Comp,
  CropBox,
  CropRect,
  LoadingOverlay,
  Modal,
  Text,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { makeClasses, toast, useElementResize } from "medior/utils/client";
import { rpc } from "medior/utils/server";

interface ImageCropProps {
  expectedHash: string;
  fileId: string;
  onClose: () => void;
}

export const ImageCrop = Comp(({ expectedHash, fileId, onClose }: ImageCropProps) => {
  const stores = useStores();
  const store = stores.carousel;

  const { css } = useClasses(null);

  const [crop, setCrop] = useState<CropRect>(null);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{ height: number; src: string; width: number }>(null);

  const imageRef = useRef<HTMLImageElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);

  // The surface mounts once the preview and crop are both set, in separate React 17 renders.
  const imageDims = useElementResize(imageRef, crop && preview);
  const surfaceDims = useElementResize(surfaceRef, crop && preview);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const result = await rpc.loadImageEditPreview({ expectedHash, fileId });
        if (!result.success) throw new Error(result.error);

        if (!cancelled) {
          setPreview(result.data);
          setCrop({ height: result.data.height, left: 0, top: 0, width: result.data.width });
        }
      } catch (error) {
        if (!cancelled) setError(error.message);
      }
    };

    load();

    return () => {
      cancelled = true;
    };
  }, [expectedHash, fileId]);

  const handleClose = () => {
    if (!store.isEditingImage) onClose();
  };

  const handleReset = () => {
    setCrop({ height: preview.height, left: 0, top: 0, width: preview.width });
  };

  const save = async (saveCopy: boolean) => {
    const result = await store.editImage({ crop, expectedHash, fileId, saveCopy });

    if (result.success) {
      toast.success(saveCopy ? "Cropped copy saved" : "Image cropped");
      onClose();
    } else toast.error(result.error);
  };

  const handleSave = () => save(false);

  const handleSaveCopy = () => save(true);

  return (
    <Modal.Container
      height="100%"
      width="100%"
      isLoading={store.isEditingImage}
      onClose={handleClose}
      onKeyDown={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
    >
      <LoadingOverlay
        isLoading={!preview && !error}
        sub={<Button text="Cancel" icon="Close" onClick={handleClose} />}
      />

      <Modal.Header>
        <Text preset="title">{"Crop Image"}</Text>
      </Modal.Header>

      <Modal.Content align="center" justify="center" overflow="hidden">
        {error && <Text>{error}</Text>}

        {preview && crop && (
          <>
            <View
              ref={surfaceRef}
              column
              flex={1}
              minHeight={0}
              width="100%"
              align="center"
              justify="center"
              overflow="hidden"
              padding={{ all: "0.5rem" }}
              position="relative"
            >
              <View
                component="img"
                ref={imageRef}
                src={preview.src}
                draggable={false}
                className={css.image}
                alt="Crop preview"
              />

              <CropBox
                crop={crop}
                setCrop={setCrop}
                disabled={store.isEditingImage}
                maskSpread={Math.max(surfaceDims.height, surfaceDims.width)}
                picture={{
                  height: imageDims.height,
                  left: imageDims.left - surfaceDims.left,
                  top: imageDims.top - surfaceDims.top,
                  width: imageDims.width,
                }}
                size={preview}
              />
            </View>

            <Text>{`${crop.width} × ${crop.height} px`}</Text>
          </>
        )}
      </Modal.Content>

      <Modal.Footer>
        <Button
          text="Reset"
          icon="RestartAlt"
          onClick={handleReset}
          disabled={!preview || store.isEditingImage}
        />

        <Button text="Cancel" icon="Close" onClick={handleClose} disabled={store.isEditingImage} />

        <Button
          text="Save a Copy"
          icon="SaveAs"
          onClick={handleSaveCopy}
          disabled={!crop || store.isEditingImage}
        />

        <Button
          text="Save"
          icon="Save"
          onClick={handleSave}
          disabled={!crop || store.isEditingImage}
        />
      </Modal.Footer>
    </Modal.Container>
  );
});

const useClasses = makeClasses({
  image: {
    maxHeight: "100%",
    maxWidth: "100%",
    userSelect: "none",
  },
});
