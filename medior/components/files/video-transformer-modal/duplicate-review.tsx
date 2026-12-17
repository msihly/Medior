import { shell } from "@electron/remote";
import { MouseEvent, useState } from "react";
import { Button, Comp, Detail, Modal, Text, View } from "medior/components";
import { FileTransform, useStores } from "medior/store";
import { makeClasses, toast } from "medior/utils/client";
import { rpc } from "medior/utils/server";
import { ComparisonViewer } from "./comparison-viewer";

interface DuplicateReviewProps {
  isQueueItem: boolean;
  transform: FileTransform;
}

export const DuplicateReview = Comp(({ isQueueItem, transform }: DuplicateReviewProps) => {
  const stores = useStores();
  const store = stores.file.videoTransformer;

  const { css } = useClasses(null);

  const [isComparing, setIsComparing] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const isOpen =
    store.duplicateReview?.transformId === transform.id &&
    store.duplicateReview.isQueueItem === isQueueItem;

  const closeComparison = () => setIsComparing(false);

  const closeReview = () => {
    setIsComparing(false);
    store.setDuplicateReview(null);
  };

  const handleInteraction = (event: MouseEvent) => event.stopPropagation();

  const openComparison = () => setIsComparing(true);

  const openFile = async (path: string) => {
    const error = await shell.openPath(path);
    if (error) toast.error(error);
  };

  const openMatch = () => openFile(transform.duplicatePath);

  const openOriginal = () => openFile(transform.beforePath);

  const showReview = () => store.setDuplicateReview({ isQueueItem, transformId: transform.id });

  const inspectOutputHash = async (event: MouseEvent) => {
    event.stopPropagation();
    setIsLoading(true);

    try {
      const res = await rpc.inspectFileTransformDuplicate({ id: transform.id });
      if (!res.success) return toast.error(res.error);

      if (!res.data) return toast.info("No other file currently has the recorded output hash.");

      transform.update(res.data);
      showReview();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setIsLoading(false);
    }
  };

  const openReview = (event: MouseEvent) => {
    event.stopPropagation();

    if (transform.duplicateFileId) showReview();
    else inspectOutputHash(event);
  };

  const mergeDuplicate = async () => {
    setIsLoading(true);

    try {
      const res = await rpc.mergeFileTransformDuplicate({ id: transform.id });
      if (!res.success) throw new Error(res.error);

      closeReview();
      toast.success("Merged metadata and collections, then archived the original");

      const queueRes = await store.loadQueue({ noCache: true, withFullCount: true });
      if (!queueRes.success) toast.error(queueRes.error);

      const countRes = await store.loadQueueCount();
      if (!countRes.success) toast.error(countRes.error);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setIsLoading(false);
    }
  };

  return !transform.duplicateFileId ? null : (
    <>
      <Button
        text="Review Duplicate"
        icon="Compare"
        onClick={openReview}
        loading={isLoading}
        disabled={isLoading}
      />

      {isOpen && (
        <Modal.Container
          onClose={closeReview}
          onClick={handleInteraction}
          onDoubleClick={handleInteraction}
          width="60rem"
        >
          <Modal.Header>
            <Text preset="title">{"Duplicate Output"}</Text>
          </Modal.Header>

          <Modal.Content>
            <Text>
              {"The re-encoded output matched an existing file's MD5, so the original was kept."}
            </Text>

            {[
              ["Original file ID", transform.fileId],
              ["Original path", transform.beforePath],
              ["Original MD5", transform.beforeHash],
              ["Matched file ID", transform.duplicateFileId],
              ["Matched path", transform.duplicatePath],
              ["Output / matched MD5", transform.afterHash],
              ["Output path", transform.afterPath],
            ].map(([label, value]) => (
              <Detail
                key={label}
                label={label}
                value={
                  <Text className={css.value} overflowWrap="anywhere">
                    {value || "--"}
                  </Text>
                }
              />
            ))}

            <View row spacing="0.5rem">
              <Button
                text="Recheck Match"
                icon="Refresh"
                onClick={inspectOutputHash}
                loading={isLoading}
                disabled={isLoading || transform.status === "MERGED"}
              />

              <Button text="Open Original" icon="OpenInNew" onClick={openOriginal} />

              <Button text="Open Match" icon="OpenInNew" onClick={openMatch} />

              <Button text="Compare Original / Match" icon="Compare" onClick={openComparison} />
            </View>
          </Modal.Content>

          <Modal.Footer>
            <Button
              text="Merge & Archive Original"
              icon="Archive"
              onClick={mergeDuplicate}
              disabled={isLoading || store.isTransforming || transform.status === "MERGED"}
              loading={isLoading}
            />

            <Button text="Close" icon="Close" onClick={closeReview} />
          </Modal.Footer>

          {isComparing && (
            <ComparisonViewer
              onClose={closeComparison}
              outputLabel="Existing Match"
              outputPath={transform.duplicatePath}
              transform={transform}
            />
          )}
        </Modal.Container>
      )}
    </>
  );
});

const useClasses = makeClasses({
  value: {
    userSelect: "text",
  },
});
