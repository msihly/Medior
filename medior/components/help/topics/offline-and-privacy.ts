import type { HelpTopic } from "./types";

export const OFFLINE_AND_PRIVACY_TOPIC: HelpTopic = {
  icon: "PrivacyTip",
  label: "Offline and Privacy",
  sections: [
    {
      title: "What Stays Local",
      entries: [
        {
          label: "Library Files",
          summary: "Stored files, mirror copies, and scratch files live in folders you choose.",
          details: [
            "File storage locations, mirror locations, and the scratch folder are folder paths. The default storage location is a FileStorage folder in the instance folder, and there are no mirror locations or scratch folder by default.",
            "Linked folders are imported in place, and the cleanup after an import keeps their files.",
          ],
        },
        {
          label: "Model Inference",
          summary: "Transcription, translation, and visual similarity run on this computer.",
          details: [
            "Each loads its model from its own model cache folder. Transcription tries the GPU through DirectML and falls back to the CPU when it can't start there. Translation runs on the CPU. Visual similarity uses the chosen Device, which defaults to DirectML, and falls back to the CPU the same way.",
            "A model missing from the cache is downloaded only when Model Downloads is on for that feature, and all three Model Downloads settings are off by default.",
          ],
        },
        {
          label: "Audio Similarity Model",
          summary:
            "The audio similarity model is read from the model cache folder and is never downloaded.",
          details: [
            "Medior reads the model file from a medior-audio folder inside the visual similarity Model Cache Path, named for the chosen audio model with an .onnx ending. When the file is missing, audio similarity work stops with an error that names the expected path.",
            "The models are CED-Tiny, CED-Mini, CED-Small, and CED-Base, and CED-Mini is the default. The audio model runs on DirectML by default and falls back to the CPU when it can't start there.",
          ],
        },
        {
          label: "Defaults",
          summary:
            "Model Downloads, Lookups, Episode Discussion, and ComfyUI all start turned off.",
          details: [
            "Model Downloads is off for visual similarity, transcription, and translation. Lookups and Episode Discussion are off. The ComfyUI Address is blank, which leaves Medior disconnected from ComfyUI.",
          ],
        },
      ],
    },
    {
      title: "Model Downloads",
      entries: [
        {
          label: "Model Downloads",
          summary: "Allows downloading models that aren't cached from HuggingFace.",
          details: [
            "Visual similarity, transcription, and translation each have their own setting, and all three are off by default. With it off, models load only from the cache folder, so nothing is downloaded. With it on, a model that isn't cached is downloaded into its Model Cache Path the first time it is needed, and transcription and translation report each file's download percentage.",
            "Transcription offers Whisper Tiny, Base, Small, Medium, and Large V3 Turbo, each with the quantizations it supports. The default is Whisper Large V3 Turbo with INT8, and translation defaults to Q4.",
          ],
        },
        {
          label: "Model Cache Path",
          summary: "The folder models are loaded from and downloaded into.",
          details: [
            "Visual similarity, transcription, and translation each have their own path, and all three default to a ModelCache folder. A model is looked up only under its own feature's path, so a new folder needs the model there again.",
            "Changing the path or the model makes the next run load from the new place.",
          ],
        },
        {
          label: "Missing Model Error",
          summary: "What happens when a model isn't cached and downloads are off.",
          details: [
            "The work stops with a message that the visual similarity, transcription, or translation model isn't in the model cache and Model Downloads is off, naming the setting to turn on.",
            "A missing model isn't retried on the CPU.",
          ],
        },
      ],
    },
    {
      title: "Media Program Lookups",
      entries: [
        {
          label: "Lookups",
          summary: "Allows looking up programs on TVDB, TMDB, TVMaze, and AniList.",
          details: [
            "Lookups are off by default. They send program titles, years, program and person IDs, and the API keys of the sources that take them to TVDB, TMDB, TVMaze, and AniList, and download images and cast photos from their servers. Requests go to api4.thetvdb.com, api.themoviedb.org, api.tvmaze.com, and graphql.anilist.co, and artwork comes from the sources' image servers, including image.tmdb.org for TMDB.",
            "Requests time out after 30 seconds and image downloads after 60 seconds. A source that answers that it is rate-limited is tried up to 3 more times, each after the wait it asks for, or 10 seconds when it names none.",
            "Every lookup and image download checks the setting first and fails while it is off. Cast person details are skipped while it is off, which leaves birth dates, genders, and tags unread. Turning Lookups off also ends a wait on a rate limit.",
          ],
        },
        {
          label: "Episode Discussion",
          summary: "Opens a Google search for an episode's Reddit discussion in your browser.",
          details: [
            "It is off by default. When it is on, the action opens a google.com search in the default browser for the word reddit, the program's name, and the episode label. The label is the season and episode number, or text matched from the file name when the season has no number. While it is off, the action is refused.",
          ],
        },
        {
          label: "TVDB API Key",
          summary: "The key sent to TVDB to log in.",
          details: [
            "Medior sends the key to TVDB to log in, then uses the token it gets back. It logs in again after 28 days or when the key or the PIN changes.",
            "A TVDB lookup with a blank key fails.",
          ],
        },
        {
          label: "TVDB PIN",
          summary: "The subscriber PIN for user-supported TVDB keys.",
          details: [
            "The PIN is sent with the key in the login request, and it is left out when the setting is blank.",
          ],
        },
        {
          label: "TMDB Token",
          summary: "The API Read Access Token sent to TMDB with each request.",
          details: [
            "Use TMDB's API Read Access Token, not the API Key. Medior sends it as a bearer token with each request to api.themoviedb.org, and a TMDB lookup with a blank token fails.",
            "TVMaze and AniList requests don't take a key, and Medior sends none to them.",
          ],
        },
      ],
    },
    {
      title: "ComfyUI",
      entries: [
        {
          label: "Address",
          summary:
            "The address of the ComfyUI server Medior connects to, blank to leave the integration off.",
          details: [
            "The address is blank by default, and every ComfyUI request fails while it is blank. Medior sends requests to ComfyUI and to the momo-minimax routes inside it, and keeps a WebSocket open to the same address, secured when the address uses https.",
            "Images, audio files, and whole videos used as job inputs are uploaded to ComfyUI. Clips are cut by momo-minimax from the video's path instead of being uploaded. New Job loads ComfyUI's frontend in a hidden window that can reach only the ComfyUI address. The address can be another computer.",
          ],
        },
        {
          label: "Start Script",
          summary: "The script that Start ComfyUI and Restart ComfyUI run on this computer.",
          details: [
            "The setting is blank by default, and both actions then fail. When it is set, Medior checks that the script exists and that the address is this computer, and fails otherwise.",
            "An address counts as this computer when its host is 127.0.0.1, ::1, localhost, or one of the computer's own network addresses.",
          ],
        },
        {
          label: "Local Address",
          summary:
            "An address on this computer lets Medior share its ffmpeg and its server with ComfyUI.",
          details: [
            "When the address is this computer, clip cutting uses Medior's own ffmpeg, and Medior sends momo-minimax its server's port and access key. Only then does Medior have momo-minimax delete its copies of files that Medior holds.",
            "For any other address, clip cutting uses the ffmpeg command of the ComfyUI computer, and Medior sends neither its port nor its key.",
          ],
        },
      ],
    },
  ],
};
