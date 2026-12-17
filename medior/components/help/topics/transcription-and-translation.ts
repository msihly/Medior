import type { HelpTopic } from "./types";

export const TRANSCRIPTION_AND_TRANSLATION_TOPIC: HelpTopic = {
  icon: "Translate",
  label: "Transcription and Translation",
  sections: [
    {
      title: "Transcribing Files",
      entries: [
        {
          label: "Transcribe",
          summary: "Transcribes a file's speech and stores the transcript with the file.",
          details: [
            "Transcribing again replaces the transcript and removes the old transcript's translations. Transcription always runs with the language set to English.",
            "Minimizing Transcribe Files keeps the job running. Stopping ends it and discards the file in progress.",
          ],
          shot: "transcription-and-translation-transcribe",
        },
        {
          label: "Automatic Transcription",
          summary:
            "The Transcriptions setting, off by default, makes file refreshes transcribe files too.",
          details: [
            "The Audio Analysis repair's Regenerate Missing Transcriptions option transcribes videos with audio that have no transcript.",
          ],
        },
      ],
    },
    {
      title: "Using Transcripts",
      entries: [
        {
          label: "Show Captions",
          summary: "The carousel plays a transcript's timed segments as captions.",
          details: [
            "Caption translations are stored with the file and shown in place of the originals.",
          ],
          shot: "transcription-and-translation-show-captions",
        },
        {
          label: "Export Transcript",
          summary: "Saves a transcript as an SRT subtitle file without changing the library.",
          details: [],
        },
        {
          label: "After Transforms",
          summary: "A remux keeps the transcript, and a re-encode or splice replacement clears it.",
          details: [
            "A mux keeps it when the output's first audio track is the original's first audio track, or when neither has audio.",
            "A re-encode or splice replacement removes all caption translations. A remux or mux removes the translations of embedded subtitle tracks and of a transcript that was not kept.",
          ],
        },
      ],
    },
    {
      title: "Translating",
      entries: [
        {
          label: "Translate",
          summary: "Translates file names, transcripts, and subtitles into the Target Language.",
          details: [
            "From File Info, only the name and transcript are translated. Otherwise companion subtitle files, except IDX files, and embedded text subtitle tracks are included.",
            "Anything already translated into the Target Language is skipped unless you use Translate Again, which replaces it.",
          ],
        },
        {
          label: "Target Language",
          summary:
            "Translations in other languages are kept, but only those in the current Target Language are shown.",
          details: [],
        },
        {
          label: "Translated File Names",
          summary:
            "Show on File Cards chooses whether cards show a file's original or translated name.",
          details: [
            "Renaming a file or changing the Target Language shows the original name until the file is translated again.",
          ],
        },
        {
          label: "Episode Titles",
          summary:
            "Translate Title translates the metadata titles of the selected episodes, whether or not their files exist.",
          details: [
            "Show on Episode Cards shows translated titles only after Translation is saved as the choice.",
          ],
        },
        {
          label: "Translation Model",
          summary: "HY-MT1.5 1.8B always runs on the CPU.",
          details: [],
        },
      ],
    },
    {
      title: "Models and Downloads",
      entries: [
        {
          label: "Model Downloads",
          summary:
            "Transcription, Translation, and Vectors each have a Model Downloads setting, off by default.",
          details: [
            "While it is off, models load only from the cache and nothing is requested from Hugging Face. Each file that needs a missing model fails with a message naming where to turn Model Downloads on, and the job moves on.",
            "While it is on, a missing model is downloaded from Hugging Face the first time it is needed. Transcription downloads onnx-community's timestamped Whisper builds, translation its HY-MT1.5 1.8B ONNX build, and visual similarity Xenova's dinov2-small.",
          ],
        },
        {
          label: "Model Cache Path",
          summary: "Each group has its own cache folder.",
          details: ["A group pointed at a folder without its model must download it again."],
        },
      ],
    },
    {
      title: "When Something Fails",
      entries: [
        {
          label: "File Failures",
          summary:
            "A file without audio, with no speech found, or that no longer exists fails without stopping the job.",
          details: [
            "A file with no speech found has its stored transcript replaced by the empty result.",
          ],
        },
        {
          label: "Interruptions",
          summary:
            "Stopping a job or closing Medior keeps finished files and translation parts and loses only the one in progress.",
          details: [
            "Jobs don't resume after a restart. Translating again skips what is stored, but transcribing again redoes every file it is given.",
          ],
        },
      ],
    },
  ],
};
