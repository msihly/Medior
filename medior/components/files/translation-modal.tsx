import { useEffect, useState } from "react";
import { FileSchema, MediaProgramSchema } from "medior/_generated/server";
import {
  Button,
  Card,
  Comp,
  Detail,
  JobProgress,
  JobStopButton,
  LoadingOverlay,
  Modal,
  Radio,
  Text,
  UniformList,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, copyToClipboard, toast, useCancellableLoad } from "medior/utils/client";
import {
  formatCaptionSegments,
  getCaptionTranslation,
  getNameTranslation,
  getTitleTranslation,
  hasTranscription,
} from "medior/utils/common";
import { rpc } from "medior/utils/server";

/** What each kind of translation names its texts and the cards that show them. */
const KIND_LABELS = {
  files: { cards: "File Cards", text: "Name", title: "Translation" },
  titles: { cards: "Episode Cards", text: "Title", title: "Title Translation" },
};

export interface TranslationModalProps {
  /** Files' names and transcripts, or the episode titles from a program's metadata. */
  kind: keyof typeof KIND_LABELS;
}

/**
 * Translates files' names and transcripts, or a program's episode titles, into the target language, showing the server job's progress, then each original beside its translation and which of them shows on cards.
 */
export const TranslationModal = Comp(({ kind }: TranslationModalProps) => {
  const stores = useStores();
  const fileStore = stores.file.translation;
  const titleStore = stores.mediaProgram.titleTranslation;
  const store = kind === "files" ? fileStore : titleStore;

  const [files, setFiles] = useState<FileSchema[]>([]);
  const [program, setProgram] = useState<MediaProgramSchema>(null);

  const load = useCancellableLoad();

  const labels = KIND_LABELS[kind];
  const language = stores.home.settings.file.translation.language;
  const isBusy = store.isTranslating || store.isSaving || load.isLoading;
  const rows =
    kind === "files"
      ? files.map((file) => ({
          id: file.id,
          original: file.originalName,
          translation: getNameTranslation(file, language)?.text,
        }))
      : titleStore.titles.map((title) => ({
          id: title,
          original: title,
          translation: getTitleTranslation(program, title, language)?.text,
        }));
  const translatedTexts = rows.map((row) => row.translation).filter(Boolean);
  // Only a single file's transcript is shown, and only when the translation covers it.
  const transcriptFile =
    kind === "files" &&
    files.length === 1 &&
    hasTranscription(files[0].transcription) &&
    (!fileStore.sources || fileStore.sources.includes("transcript"))
      ? files[0]
      : null;
  const transcriptTranslation = getCaptionTranslation(transcriptFile, "transcript", language);

  useEffect(() => {
    if (!store.isTranslating) load.run(kind === "files" ? loadFiles : loadProgram);
  }, [store.isTranslating]);

  /** A running translation keeps going from the corner, where the modal can be restored. */
  const handleClose = () => {
    if (store.isTranslating) handleMinimize();
    else {
      load.cancel();
      store.close();
    }
  };

  const handleCopy = () =>
    copyToClipboard(
      translatedTexts.join("\n"),
      translatedTexts.length === 1 ? "Copied translation" : "Copied translations",
    );

  const handleMinimize = () => store.setIsMinimized(true);

  const handleRetranslate = async () => {
    const res = await store.translate({ force: true });
    if (!res.success) toast.error(res.error);
  };

  /** Saving closes the modal, which clears what it shows. */
  const handleSave = async () => {
    const isSingle = rows.length === 1;

    const res = await store.save();
    if (!res.success) toast.error(res.error);
    else toast.success(isSingle ? "Translation saved" : "Translations saved");
  };

  /** The files as the translation stored them, starting from the choice they share, if any. */
  const loadFiles = async (signal: AbortSignal) => {
    const fileIds = [...fileStore.fileIds];

    const res = await rpc.listFile(
      { args: { filter: { id: fileIds }, withCount: false } },
      { signal },
    );

    signal.throwIfAborted();

    if (!res.success) throw new Error(res.error);

    const filesById = new Map(res.data.items.map((file) => [file.id, file]));
    const loadedFiles = fileIds.map((id) => filesById.get(id)).filter(Boolean);
    const displays = new Set(
      loadedFiles.map((file) => getNameTranslation(file, language)?.display ?? "translation"),
    );

    setFiles(loadedFiles);
    fileStore.setDisplay(displays.size === 1 ? [...displays][0] : "translation");
  };

  /** The program as the translation stored it, starting from the choice its titles share, if any. */
  const loadProgram = async (signal: AbortSignal) => {
    const res = await rpc.listMediaProgram(
      { args: { filter: { id: titleStore.programId }, withCount: false } },
      { signal },
    );

    signal.throwIfAborted();

    if (!res.success) throw new Error(res.error);

    const loadedProgram = res.data.items[0] ?? null;
    const displays = new Set(
      titleStore.titles.map(
        (title) => getTitleTranslation(loadedProgram, title, language)?.display ?? "translation",
      ),
    );

    setProgram(loadedProgram);
    titleStore.setDisplay(displays.size === 1 ? [...displays][0] : "translation");
  };

  return (
    <Modal.Container
      width="100%"
      maxWidth="60rem"
      visible={!store.isMinimized}
      onClose={handleClose}
    >
      <LoadingOverlay
        isLoading={isBusy && !store.job}
        sub={
          store.isSaving ? (
            <Text>{"Saving…"}</Text>
          ) : load.isLoading ? (
            <Button text="Cancel" icon="Close" onClick={handleClose} />
          ) : null
        }
      />

      <Modal.Header>
        <Text preset="title">{labels.title}</Text>
      </Modal.Header>

      {/* The progress or loading shown in the modal needs room before the rows fill it. */}
      {store.job ? (
        <Modal.Content align="center" justify="center" minHeight="16rem">
          <JobProgress job={store.job} embedded />
        </Modal.Content>
      ) : (
        <Modal.Content spacing="1rem" minHeight={isBusy ? "16rem" : undefined}>
          <View column spacing="0.5rem">
            {rows.map((row) => (
              <UniformList key={row.id} row spacing="1rem">
                <Detail
                  label={`Original ${labels.text}`}
                  value={row.original}
                  whiteSpace="normal"
                  valueProps={{ overflowWrap: "anywhere" }}
                  minWidth={0}
                />

                <Detail
                  label={`Translated ${labels.text}`}
                  value={row.translation}
                  whiteSpace="normal"
                  valueProps={{ overflowWrap: "anywhere" }}
                  minWidth={0}
                />
              </UniformList>
            ))}
          </View>

          {transcriptFile && (
            <UniformList row spacing="1rem">
              <Detail
                label="Original Transcript"
                minWidth={0}
                value={
                  <Card height="15rem" overflow="auto">
                    <Text flexShrink={0} whiteSpace="pre-wrap">
                      {transcriptFile.transcription.segments?.length
                        ? formatCaptionSegments(transcriptFile.transcription.segments)
                        : transcriptFile.transcription.text}
                    </Text>
                  </Card>
                }
              />

              <Detail
                label="Translated Transcript"
                minWidth={0}
                value={
                  transcriptTranslation && (
                    <Card height="15rem" overflow="auto">
                      <Text flexShrink={0} whiteSpace="pre-wrap">
                        {formatCaptionSegments(transcriptTranslation.segments)}
                      </Text>
                    </Card>
                  )
                }
              />
            </UniformList>
          )}

          <View row align="center" spacing="0.5rem">
            <Text preset="detail-label">{`Show on ${labels.cards}`}</Text>

            <Radio
              label="Original"
              checked={store.display === "original"}
              setChecked={() => store.setDisplay("original")}
              flex="none"
              width="auto"
            />

            <Radio
              label="Translation"
              checked={store.display === "translation"}
              setChecked={() => store.setDisplay("translation")}
              flex="none"
              width="auto"
            />
          </View>
        </Modal.Content>
      )}

      <Modal.Footer>
        {store.job ? (
          <>
            <JobStopButton job={store.job} />

            <Button text="Minimize" icon="IndeterminateCheckBox" onClick={handleMinimize} />
          </>
        ) : (
          <>
            <Button
              text="Close"
              icon="Close"
              onClick={handleClose}
              colorOnHover={colors.custom.red}
            />

            <Button
              text="Copy"
              icon="ContentCopy"
              onClick={handleCopy}
              disabled={!translatedTexts.length}
              colorOnHover={colors.custom.blue}
            />

            <Button
              text="Translate Again"
              icon="Refresh"
              onClick={handleRetranslate}
              disabled={store.isTranslating || store.isSaving}
              colorOnHover={colors.custom.blue}
            />

            <Button
              text="Save"
              icon="Save"
              onClick={handleSave}
              disabled={!translatedTexts.length || store.isTranslating}
              colorOnHover={colors.custom.blue}
            />
          </>
        )}
      </Modal.Footer>
    </Modal.Container>
  );
});
