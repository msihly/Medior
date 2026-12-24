import { useEffect, useRef, useState } from "react";
import { ModelCreationData } from "mobx-keystone";
import { FaceModel as FaceModelSchema, TagSchema } from "medior/_generated/server";
import {
  Button,
  Card,
  CenteredText,
  Comp,
  FileBase,
  LoadingOverlay,
  Modal,
  TagInput,
  Text,
  View,
} from "medior/components";
import { FaceModel, tagToOption, useStores } from "medior/store";
import { colors, derefMobx, makeClasses, toast, useElementResize } from "medior/utils/client";
import { mergeDetectedFaces } from "medior/utils/common";
import { rpc } from "medior/utils/server";
import { FaceBox } from ".";

type FaceModelWithImage = { dataUrl: string; faceModel: FaceModel };

interface SourceImage {
  element: HTMLImageElement;
  height: number;
  src: string;
  width: number;
}

export const FaceRecognitionModal = Comp(() => {
  const stores = useStores();
  const store = stores.faceRecog;

  const { css } = useClasses(null);

  const [detectedFacesWithImages, setDetectedFacesWithImages] = useState<FaceModelWithImage[]>([]);
  const [isLoadingFaces, setIsLoadingFaces] = useState(false);
  const [sourceImage, setSourceImage] = useState<SourceImage>(null);

  const imageRef = useRef<HTMLImageElement>(undefined);
  const loadRevision = useRef(0);
  const savedFaces = useRef<FaceModelSchema[]>([]);

  const file = store.activeFile;
  const hasDetectedFaces = store.detectedFaces?.length > 0;

  useEffect(
    () => () => {
      loadRevision.current++;
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const image = await loadSourceImage();

        if (!cancelled) setSourceImage(image);
      } catch (error) {
        if (!cancelled) toast.error(error);
      }
    };

    load();

    return () => {
      cancelled = true;
    };
  }, [file.id]);

  useEffect(() => {
    if (!sourceImage) return;

    try {
      setDetectedFacesWithImages(addImagesToDetectedFaces([...store.detectedFaces]));
    } catch (error) {
      toast.error(error);
    }
  }, [sourceImage, store.detectedFaces, store.detectedFaces.length]);

  const addImagesToDetectedFaces = (faceModels: FaceModel[]): FaceModelWithImage[] => {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not create canvas context");

    const { element, height, width } = sourceImage;
    const scaleX = element.naturalWidth / width;
    const scaleY = element.naturalHeight / height;

    return faceModels.map((faceModel) => {
      const box = faceModel.box;

      canvas.width = box.width;
      canvas.height = box.height;
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(
        element,
        box.x * scaleX,
        box.y * scaleY,
        box.width * scaleX,
        box.height * scaleY,
        0,
        0,
        canvas.width,
        canvas.height,
      );

      return { dataUrl: canvas.toDataURL(), faceModel };
    });
  };

  const addSelectedTags = async (faceModels: FaceModelSchema[]) => {
    const tagIds = faceModels.map((face) => face.tagId).filter(Boolean);
    const res = await rpc.listTag({ filter: { id: tagIds } });

    if (!res.success) throw new Error(res.error);

    const tagMap = new Map<string, TagSchema>(res.data.map((tag) => [tag.id, tag]));

    return faceModels.map((face) => ({
      ...face,
      selectedTag: tagMap.has(face.tagId) ? tagToOption(tagMap.get(face.tagId)) : null,
    }));
  };

  const detectFaces = async () => {
    const revision = ++loadRevision.current;

    store.setIsDetecting(true);

    try {
      const res = await rpc.detectFaces({ fileId: file.id });

      if (revision !== loadRevision.current) return;

      if (!res.success) throw new Error(res.error);

      const { faces, hash, image } = res.data;
      if (hash !== file.hash)
        throw new Error("Image changed. Reopen Face Recognition and try again.");

      const detectedFaces = await addSelectedTags(faces);

      if (revision !== loadRevision.current) return;

      store.setIsDetecting(false);

      if (detectedFaces.length === 0) return toast.warn("No new faces detected");

      showFaces(
        mergeDetectedFaces(
          store.detectedFaces.map(({ box, descriptors, fileId, model, selectedTag, tagId }) =>
            derefMobx({ box, descriptors, fileId, model, selectedTag, tagId }),
          ),
          detectedFaces.map((face) => ({ ...face, tagId: null })),
          image,
        ),
      );
    } catch (err) {
      if (revision === loadRevision.current) {
        store.setIsDetecting(false);
        toast.error(err.message);
      }
    }
  };

  const handleClose = () => {
    if (store.isSaving) return;

    loadRevision.current++;
    store.setIsDetecting(false);
    store.setDetectedFaces([]);
    store.setIsModalOpen(false);
  };

  const handleDetect = () => {
    if (!store.isDisabled && !isLoadingFaces) detectFaces();
  };

  const handleSave = async () => {
    const res = await store.registerDetectedFaces({
      expectedFaces: savedFaces.current,
      onSaved: (faceModels) => {
        savedFaces.current = faceModels;
      },
    });

    if (!res.success) toast.error(res.error);
    else {
      toast.success("Faces saved successfully!");
      handleClose();
    }
  };

  const loadFaceModels = async () => {
    const revision = ++loadRevision.current;

    setIsLoadingFaces(true);

    try {
      const res = await rpc.listFaceModels({ ids: [file.id] });

      if (revision !== loadRevision.current) return;

      if (!res.success) throw new Error(res.error);

      savedFaces.current = res.data;

      const faces = await addSelectedTags(res.data);

      if (revision !== loadRevision.current) return;

      setIsLoadingFaces(false);

      if (!faces.length) await detectFaces();
      else showFaces(faces.map((face) => ({ ...face, tagId: face.selectedTag?.id ?? null })));
    } catch (err) {
      if (revision === loadRevision.current) {
        setIsLoadingFaces(false);
        toast.error("Failed to load file's face models");
      }
    }
  };

  const loadImage = (src: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();

      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Could not load image"));
      image.src = src;
    });

  const loadSourceImage = async (): Promise<SourceImage> => {
    try {
      const element = await loadImage(file.path);
      return {
        element,
        height: element.naturalHeight,
        src: file.path,
        width: element.naturalWidth,
      };
    } catch {
      const res = await rpc.loadImageEditPreview({ expectedHash: file.hash, fileId: file.id });
      if (!res.success) throw new Error(res.error);

      return { ...res.data, element: await loadImage(res.data.src) };
    }
  };

  const showFaces = (faces: ModelCreationData<FaceModel>[]) =>
    store.setDetectedFaces(faces.map((face) => new FaceModel(face)));

  useEffect(() => {
    loadFaceModels();
  }, [file.id]);

  const imageDims = useElementResize(imageRef, sourceImage);
  const heightScale = (imageDims?.height || imageRef.current?.height) / sourceImage?.height;
  const widthScale = (imageDims?.width || imageRef.current?.width) / sourceImage?.width;
  const offsetLeft = imageRef.current?.offsetLeft || 0;
  const offsetTop = imageRef.current?.offsetTop || 0;

  return (
    <Modal.Container isLoading={store.isSaving} onClose={handleClose} width="100%" height="100%">
      <LoadingOverlay
        isLoading={!store.isSaving && (store.isDisabled || isLoadingFaces)}
        sub={<Button text="Cancel" icon="Close" onClick={handleClose} />}
      />

      <Modal.Header>
        <Text preset="title">{"Face Recognition"}</Text>
      </Modal.Header>

      <Modal.Content>
        <View row flex={1} spacing="0.5rem" className={css.rootContainer}>
          <Card column height="100%" width="16rem" overflow="auto" spacing="0.5rem">
            {!detectedFacesWithImages?.length ? (
              <CenteredText text="No faces detected" />
            ) : (
              detectedFacesWithImages.map(({ dataUrl, faceModel: face }, i) => (
                <FileBase.Container key={i} height="16rem" overflow="initial" disabled>
                  <FileBase.Image thumb={{ path: dataUrl }} height="100%" fit="contain" />

                  <View flex={0}>
                    <TagInput
                      value={face.selectedTag ? [face.selectedTag] : []}
                      onChange={(val) => face.setSelectedTag(val[0] ?? null)}
                      inputProps={{ color: face.boxColor }}
                      single
                    />
                  </View>
                </FileBase.Container>
              ))
            )}
          </Card>

          <Card
            column
            flex={1}
            align="center"
            justify="center"
            height="100%"
            width="100%"
            overflow="hidden"
            padding={{ all: 0 }}
          >
            <View column align="center" justify="center" height="100%" width="fit-content">
              {sourceImage && (
                <View
                  component="img"
                  ref={imageRef}
                  src={sourceImage.src}
                  className={css.image}
                  alt={file.originalName}
                  draggable={false}
                />
              )}

              {detectedFacesWithImages?.map?.(({ faceModel: face }, i) => (
                <FaceBox key={i} {...{ face, heightScale, offsetLeft, offsetTop, widthScale }} />
              ))}
            </View>
          </Card>
        </View>
      </Modal.Content>

      <Modal.Footer>
        <Button
          text="Close"
          icon="Close"
          onClick={handleClose}
          disabled={store.isDisabled}
          colorOnHover={colors.custom.red}
        />

        <Button
          text={hasDetectedFaces ? "Redetect" : "Detect"}
          icon="Search"
          onClick={handleDetect}
          disabled={store.isDisabled}
          colorOnHover={hasDetectedFaces ? colors.custom.purple : colors.custom.blue}
        />

        <Button
          text="Save"
          icon="Save"
          onClick={handleSave}
          disabled={!detectedFacesWithImages.length || store.isDisabled}
          color={colors.custom.green}
        />
      </Modal.Footer>
    </Modal.Container>
  );
});

const useClasses = makeClasses({
  image: {
    height: "fit-content",
    maxHeight: "100%",
    objectFit: "contain",
    width: "100%",
  },
  rootContainer: {
    maxHeight: "-webkit-fill-available",
  },
});
