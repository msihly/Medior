import type { HelpTopic } from "./types";

export const TRANSCRIPTION_AND_TRANSLATION_TOPIC: HelpTopic = {
  icon: "Translate",
  label: "Transcription and Translation",
  sections: [
    {
      title: "Local Transcription",
      entries: [
        {
          label: "Transcribe",
          summary:
            "Transcribes a file's speech on this computer and stores the transcript with the file.",
          details: [
            "Transcribing needs a file with an audio track and starts a transcription job. Files sent while a transcription is running join that job instead of starting another, so the model stays loaded between them, and a file already waiting in the job is not added twice.",
            "The job handles one file at a time in disk order. Each transcript is saved as soon as its file finishes, so stopping the job keeps the files already done. Transcribing a file again replaces its transcript and removes the translations of the old transcript.",
            "Transcription runs regardless of the Transcriptions setting, which only decides whether file refreshes transcribe on their own.",
          ],
        },
        {
          label: "Transcribe Files",
          summary: "Follows a running transcription and its transcript as it grows.",
          details: [
            "The transcript grows segment by segment while the file is transcribed. Segments that fall in the 5 second overlap between two chunks are held back until the merged result settles, and each 300 second stretch is replaced by its final segments once it finishes.",
            "Minimizing keeps the job running. Stopping ends the job and discards the file in progress.",
          ],
        },
        {
          label: "Transcriptions",
          summary: "Decides whether file refreshes transcribe files on their own.",
          details: [
            "The Transcriptions setting is off by default. When it is on, a file refresh also transcribes the file. The Waveforms setting, on by default, decides the same for waveform peaks.",
            "The Audio Analysis repair has a Regenerate Missing Transcriptions option with an optional maximum duration, which transcribes videos with audio that have no transcript.",
          ],
        },
        {
          label: "Transcription Model",
          summary: "Chooses the Whisper model that transcribes the audio.",
          details: [
            "The choices are Whisper Tiny, Whisper Base, Whisper Small, Whisper Medium, and Whisper Large V3 Turbo, the timestamped ONNX builds published by onnx-community on Hugging Face. The default is Whisper Large V3 Turbo.",
            "Changing the model keeps the current Quantization when the new model offers it, and otherwise switches to INT8, or to the model's first option when INT8 is not offered. The new model loads for the next transcription.",
          ],
        },
        {
          label: "Quantization",
          summary: "Chooses the numeric precision the transcription model loads in.",
          details: [
            "Only the precisions the chosen model ships are offered. Tiny, Base, and Small offer BNB4, FP16, FP32, INT8, Q4, Q8, and UINT8, Large V3 Turbo adds Q4F16 to those, and Medium offers FP32, INT8, and UINT8. The default is INT8.",
            "A change loads the model again for the next transcription, and a precision not yet in the model cache needs Model Downloads to be on.",
          ],
        },
        {
          label: "Audio Processing",
          summary: "Splits the audio into stretches and chunks and transcribes them in order.",
          details: [
            "ffmpeg decodes the audio to 16 kilohertz mono. The transcript is built in stretches of 300 seconds with 5 seconds of extra audio read on either side, and each segment belongs to the stretch that holds its midpoint.",
            "Within a stretch, Whisper works in 29 second chunks with 5 second overlaps that are merged afterward. Every segment is stored with a start time, an end time, and its text, and the full text is stored with them. Transcription always runs with the language set to English.",
            "The model first tries the GPU through DirectML and falls back to the CPU when it cannot load there. No setting chooses the device. The model is unloaded once no transcription or refresh needs it.",
          ],
        },
      ],
    },
    {
      title: "Transcripts and Captions",
      entries: [
        {
          label: "Transcript Storage",
          summary: "Stores each transcript with its file and makes it searchable.",
          details: [
            "A transcript holds the full text and its timed segments. The Transcribed filter finds files that have a transcript or lack one, and the Transcription filter matches text in transcripts and in stored caption translations.",
            "A remux keeps the transcript. A mux keeps it when the output's first audio track is the original's first audio track, or when neither has audio. A re-encode or splice replacement clears it.",
          ],
        },
        {
          label: "Show Captions",
          summary: "Plays a transcript as captions in the carousel.",
          details: [
            "The carousel shows the transcript's cues at the playback time and offers the transcript alongside companion subtitles and embedded text tracks. It keeps the transcript selected when no remembered subtitle language matches.",
            "A transcript without timed segments still exports and translates but shows no captions. See Carousel and Player for the caption behavior.",
          ],
        },
        {
          label: "Export Transcript",
          summary: "Saves a transcript as an SRT subtitle file.",
          details: [
            "Exporting needs a file with a transcript and asks where to save, suggesting the file's original name with the SRT extension.",
            "Each timed segment becomes one cue, and a transcript with text only becomes a single cue that spans the file's duration. Only the chosen file is written, and nothing in the library changes.",
          ],
        },
      ],
    },
    {
      title: "Translation",
      entries: [
        {
          label: "Translate",
          summary: "Translates file names, transcripts, and subtitles into the Target Language.",
          details: [
            "Translating starts a translation job for the chosen files. The job handles one file at a time in disk order, and files sent while it runs join it. Translating from File Info covers only the file's name and transcript.",
            "Otherwise each file's name, its transcript, each companion subtitle file except IDX files, and each embedded text subtitle track are translated. Anything that already has a translation into the Target Language is skipped, and Translate Again replaces every translation it covers. Each part is saved as soon as it finishes, so a stopped job keeps what it completed.",
            "Texts go to the model in batches of 8, and a text that appears several times is translated once. Blank texts stay unchanged. A subtitle track that cannot be read is reported as a failure and skipped, and the rest continue.",
          ],
        },
        {
          label: "Target Language",
          summary: "Chooses the language every translation is made into.",
          details: [
            "Target Language defaults to English and offers 38 languages, including Cantonese, Chinese, and Traditional Chinese.",
            "Each stored translation records its language, so translating into another language keeps the earlier ones, and only translations in the current Target Language are shown. The setting is read as each file starts, so a change applies from the next file and all translations of one file share one language.",
          ],
        },
        {
          label: "Quantization",
          summary: "Chooses the precision of the translation model.",
          details: [
            "The choices are FP16, FP32, Q4, and Q4F16, and the default is Q4. The model is HY-MT1.5 1.8B in an ONNX build from onnx-community, and a change loads it again for the next translation.",
            "The model always runs on the CPU and is asked for the translation only. Output is deterministic with no sampling, a repetition penalty of 1.05, and a length limit of three times the source's tokens plus 32. Prompts are written in Chinese when the target is Cantonese, Chinese, or Traditional Chinese, or when the text has Chinese characters and no Japanese kana or Korean Hangul. Other prompts are written in English.",
          ],
        },
        {
          label: "Show on File Cards",
          summary: "Chooses whether file cards show a file's original name or its translated name.",
          details: [
            "Saving the choice applies it to every file in the translation, and files without a translation of their current name are left alone. Until a choice is saved, cards show the original name. A name translation belongs to the name it was made from and to its language, so renaming a file or changing the Target Language shows the original name until the file is translated again.",
            "Copy puts the translated names on the clipboard. Translate Again repeats the job with the existing translations replaced and keeps the choice already saved for each file.",
          ],
        },
        {
          label: "Translate Title",
          summary: "Translates the episode titles of a media program.",
          details: [
            "It translates the metadata title of the episode, or of every selected episode, whether or not the episode's file exists. Titles are stored with the program by title and language, and Show on Episode Cards chooses between the original and translated titles. Episode cards show a translated title only after Translation is saved as the choice.",
            "Titles that already have a translation are reused unless Translate Again is used. Each batch of titles is saved as soon as it finishes. The model, language, and download settings are the same as for files.",
          ],
        },
        {
          label: "Caption Translation",
          summary: "Translates the captions shown in the carousel.",
          details: [
            "Translating from the carousel starts a translation of the selected caption source, stores it with the file, and shows it in place of the original captions once stored. Translate Again replaces it.",
            "A re-encode or splice replacement removes all caption translations. A remux or mux removes the translations of embedded subtitle tracks and the translations of a transcript that was not kept.",
          ],
        },
      ],
    },
    {
      title: "Models and Downloads",
      entries: [
        {
          label: "Model Downloads",
          summary: "Allows models missing from the cache to be downloaded from Hugging Face.",
          details: [
            "Transcription, Translation, and Vectors each have their own Model Downloads setting, off by default. While it is off, models load only from the cache and nothing is requested from Hugging Face.",
            "While it is on, a model missing from the cache is downloaded from Hugging Face the first time it is needed, with progress reported by file and percentage. The model files go into that group's model cache folder and are reused afterward.",
          ],
        },
        {
          label: "Model Cache Path",
          summary: "Sets the folder where downloaded models are kept.",
          details: [
            "Transcription, Translation, and Vectors each have a Model Cache Path, and all three default to the same ModelCache folder. A model is looked up only under its own group's path, so a group pointed at a folder without its model must download it again.",
            "The audio similarity models are never downloaded, and a missing one raises an error that names the path it was expected at.",
          ],
        },
        {
          label: "Models Used",
          summary: "Lists the model each feature loads.",
          details: [
            "Transcription uses the Whisper timestamped builds from onnx-community. Translation uses onnx-community's HY-MT1.5 1.8B ONNX build. Visual similarity uses Xenova's dinov2-small, covered in the Find Duplicates topic along with the audio models.",
            "The transcription model stays loaded while a transcription or refresh that needs it runs and unloads afterward. The translation model loads on first use and loads again only when its quantization or cache path changes.",
          ],
        },
      ],
    },
    {
      title: "Failures and Recovery",
      entries: [
        {
          label: "Missing Models",
          summary: "What happens when a model is not in the cache and downloads are off.",
          details: [
            "Each file that needs the model fails with a message that the model is not in the cache and Model Downloads is off, naming where to turn it on, and the job moves on to the next file.",
            "A missing model never falls back to the CPU. Turning Model Downloads on and running the job once fills the cache, and the setting can be turned off again afterward.",
          ],
        },
        {
          label: "GPU Fallback",
          summary: "Transcription retries on the CPU when the GPU cannot load the model.",
          details: [
            "Transcription tries the GPU through DirectML first. If loading fails for any reason other than a missing model, the failure is logged and the model loads on the CPU. Translation always uses the CPU.",
          ],
        },
        {
          label: "File Failures",
          summary: "Why a single file can fail without stopping the job.",
          details: [
            "A file without an audio track fails because it has no audio. A file whose audio produced no text counts as a failure because no speech was found, and its stored transcript is replaced by the empty result. A file that no longer exists fails as not found.",
            "Each failure is recorded against the job, and the job moves on to the next file. When the job ends, it reports how many files were transcribed.",
          ],
        },
        {
          label: "Interruptions",
          summary: "What is kept when a job is stopped or Medior closes.",
          details: [
            "A transcription saves each finished file, and a translation saves each finished part. Stopping the job or closing Medior keeps those and loses only the file or part in progress. Jobs do not resume after a restart.",
            "Translating again skips what is already stored unless Translate Again is used, while transcribing again redoes every file it is given.",
          ],
        },
      ],
    },
  ],
};
