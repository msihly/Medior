import { shell } from "@electron/remote";
import path from "path";
import { useEffect, useState } from "react";
import {
  Button,
  Card,
  ComfyFileLinks,
  Comp,
  DateDetail,
  Detail,
  DiffusionDetails,
  Icon,
  IdButton,
  LoadingOverlay,
  Modal,
  TagRow,
  Text,
  UniformList,
  View,
} from "medior/components";
import { File, useStores } from "medior/store";
import { colors, toast, useCancellableLoad } from "medior/utils/client";
import {
  Fmt,
  formatCaptionSegments,
  getCaptionTranslation,
  getNameTranslation,
  hasComfyMetadata,
  hasTranscription,
  round,
} from "medior/utils/common";
import { rpc } from "medior/utils/server";

export const InfoModal = Comp(() => {
  const stores = useStores();
  const store = stores.file;

  const [file, setFile] = useState<File>(null);

  const load = useCancellableLoad();

  const language = stores.home.settings.file.translation.language;
  const translatedName = getNameTranslation(file, language)?.text;
  const transcriptTranslation = getCaptionTranslation(file, "transcript", language);
  const translationCount = store.translation.translatedFileIds.includes(store.activeFileId)
    ? store.translation.translationCount
    : 0;

  useEffect(() => {
    loadFile();
  }, [store.activeFileId, translationCount]);

  const handleClose = () => {
    load.cancel();
    store.setIsInfoModalOpen(false);
  };

  const handleExportTranscript = async () => {
    const res = await store.exportTranscript(file);
    if (!res.success) toast.error(res.error);
  };

  const handleRefresh = async () => {
    const res = await store.refreshFiles({ ids: [file.id] });
    await reloadOnRelease(res.data);
  };

  const handleTranscribe = async () => {
    const res = await store.transcribeFiles({ ids: [file.id] });
    await reloadOnRelease(res.data);
  };

  const handleTranslate = () =>
    store.translation.open({ fileIds: [file.id], sources: ["name", "transcript"] });

  const loadFile = () =>
    load.run(async (signal) => {
      const fileRes = await rpc.listFile(
        { args: { filter: { id: store.activeFileId }, withCount: false } },
        { signal },
      );

      signal.throwIfAborted();

      if (!fileRes.success) throw new Error(fileRes.error);

      const fileSchema = fileRes.data.items[0];

      if (!fileSchema) throw new Error("File no longer exists");

      const tagsRes = await rpc.listTag({ filter: { id: fileSchema.tagIds } }, { signal });

      signal.throwIfAborted();

      if (!tagsRes.success) throw new Error(tagsRes.error);

      setFile(new File({ ...fileSchema, tags: tagsRes.data }));
    });

  const openFileLocation = () => shell.showItemInFolder(file.path);

  const openThumbLocation = () => shell.showItemInFolder(file.thumb.path);

  const reloadOnRelease = async (jobId: string) => {
    if (!jobId) return;

    await store.waitForFileRelease(file.id, jobId);

    if (store.isInfoModalOpen) await loadFile();
  };

  const extensionDetail = <Detail label="Extension" value={file?.ext} />;

  const sizeDetail = (
    <Detail
      label="Size"
      value={Fmt.bytes(file?.size)}
      tooltip={<Detail label="Original Size" value={Fmt.bytes(file?.originalSize)} />}
    />
  );

  return (
    <Modal.Container width="100%" maxWidth="50rem" onClose={handleClose}>
      <LoadingOverlay
        isLoading={load.isLoading}
        sub={<Button text="Cancel" icon="Close" onClick={handleClose} />}
      />

      <Modal.Header
        leftNode={<IdButton value={store.activeFileId} />}
        rightNode={
          file?.isCorrupted && (
            <View row justify="center" spacing="0.5rem">
              <Icon name="Warning" color={colors.custom.orange} />

              <Text preset="title" color={colors.custom.orange}>
                {"Corrupted"}
              </Text>
            </View>
          )
        }
      >
        <Text preset="title">{"File Info"}</Text>
      </Modal.Header>

      <Modal.Content spacing="1rem">
        {file?.isDocument ? (
          <UniformList row>
            {extensionDetail}

            {sizeDetail}
          </UniformList>
        ) : (
          <UniformList row>
            <View column spacing="1rem">
              {extensionDetail}

              {sizeDetail}

              <Detail
                label="Dimensions"
                value={`${file?.width} x ${file?.height}`}
                tooltip={
                  <UniformList row spacing="1rem">
                    <Detail label="Width" value={file?.width} />

                    <Detail label="Height" value={file?.height} />
                  </UniformList>
                }
              />
            </View>

            <View column spacing="1rem">
              <Detail label="Duration" value={Fmt.duration(file?.duration)} />

              <Detail label="FPS" value={file?.frameRate ? round(file.frameRate) : null} />
            </View>

            <View column spacing="1rem">
              <Detail
                label="Video Codec"
                value={file?.videoCodec}
                tooltip={<Detail label="Original Video Codec" value={file?.originalVideoCodec} />}
              />

              <Detail
                label="Audio Codec"
                value={file?.audioCodec}
                tooltip={<Detail label="Original Audio Codec" value={file?.originalAudioCodec} />}
              />
            </View>

            <View column spacing="1rem">
              <Detail
                label="Video Bitrate"
                value={file?.bitrate ? `${Fmt.bytes(file.bitrate)}/s` : null}
                tooltip={
                  <Detail
                    label="Original Video Bitrate"
                    value={file?.originalBitrate ? `${Fmt.bytes(file.originalBitrate)}/s` : null}
                  />
                }
              />

              <Detail
                label="Audio Bitrate"
                value={file?.audioBitrate ? `${Fmt.bytes(file.audioBitrate)}/s` : null}
                tooltip={
                  <Detail
                    label="Original Audio Bitrate"
                    value={
                      file?.originalAudioBitrate
                        ? `${Fmt.bytes(file.originalAudioBitrate)}/s`
                        : null
                    }
                  />
                }
              />

              <Detail
                label="Peak Decibels"
                value={
                  file?.peakDecibels === null || file?.peakDecibels === undefined
                    ? null
                    : `${round(file.peakDecibels, 2)} dBFS`
                }
              />
            </View>
          </UniformList>
        )}

        <Detail label="Original File Name" value={file?.originalName} withTooltip />

        {translatedName && (
          <Detail label="Translated File Name" value={translatedName} withTooltip />
        )}

        <Detail
          label="Original Folder"
          value={file?.originalPath ? path.dirname(file.originalPath) : null}
          withTooltip
        />

        <Detail
          label="File Path"
          value={file?.path}
          tooltip={
            <View column spacing="0.5rem">
              {file?.path ? <Button text="Open File in Folder" onClick={openFileLocation} /> : null}

              {file?.thumb?.path ? (
                <Button text="Open Thumb in Folder" onClick={openThumbLocation} />
              ) : null}
            </View>
          }
        />

        <Detail
          label="Hash"
          value={file?.hash}
          tooltip={<Detail label="Original Hash" value={file?.originalHash} />}
        />

        <UniformList row>
          <DateDetail label="Date Created" value={file?.dateCreated} />

          <DateDetail label="Date Modified" value={file?.dateModified} />

          <DateDetail label="Date Imported" value={file?.dateImported} />
        </UniformList>

        {file?.tags?.length > 0 && (
          <Detail label="Tags" value={<TagRow tags={file.tags} padding={{ top: "0.3rem" }} />} />
        )}

        {file?.description && (
          <Detail
            label="Description"
            value={
              <Text whiteSpace="pre-wrap" overflowWrap="anywhere">
                {file.description}
              </Text>
            }
          />
        )}

        {(file?.transcription?.text || file?.transcription?.segments?.length > 0) && (
          <Detail
            label="Transcript"
            value={
              <Card height="15rem" overflow="auto">
                <Text flexShrink={0} whiteSpace="pre-wrap">
                  {file.transcription.segments?.length
                    ? formatCaptionSegments(file.transcription.segments)
                    : file.transcription.text}
                </Text>
              </Card>
            }
          />
        )}

        {transcriptTranslation && (
          <Detail
            label="Translated Transcript"
            value={
              <Card height="15rem" overflow="auto">
                <Text flexShrink={0} whiteSpace="pre-wrap">
                  {formatCaptionSegments(transcriptTranslation.segments)}
                </Text>
              </Card>
            }
          />
        )}

        {hasComfyMetadata(file) && (
          <Detail
            label="ComfyUI"
            value={
              <Card>
                <DiffusionDetails comfyPrompt={file.comfyPrompt} />
              </Card>
            }
          />
        )}

        {file && <ComfyFileLinks fileId={file.id} />}
      </Modal.Content>

      <Modal.Footer>
        <Button text="Close" icon="Close" onClick={handleClose} colorOnHover={colors.custom.red} />

        <Button
          text="Refresh"
          icon="Refresh"
          onClick={handleRefresh}
          disabled={!file}
          colorOnHover={colors.custom.blue}
        />

        <Button
          text="Transcribe"
          icon="Transcribe"
          onClick={handleTranscribe}
          disabled={!file?.audioCodec || file.audioCodec === "None"}
          colorOnHover={colors.custom.blue}
        />

        <Button
          text="Export Transcript"
          icon="Subtitles"
          onClick={handleExportTranscript}
          disabled={!hasTranscription(file?.transcription)}
          colorOnHover={colors.custom.blue}
        />

        <Button
          text="Translate"
          icon="Translate"
          onClick={handleTranslate}
          disabled={!file}
          colorOnHover={colors.custom.blue}
        />
      </Modal.Footer>
    </Modal.Container>
  );
});
