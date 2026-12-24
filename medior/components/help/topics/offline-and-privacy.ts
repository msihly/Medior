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
          summary:
            "Stored files, mirror copies, backups, and the scratch folder live in folders you choose.",
          details: [
            "Linked folders are imported in place, and the cleanup after an import keeps their files.",
          ],
        },
        {
          label: "Local Models",
          summary:
            "Transcription, translation, visual similarity, audio similarity, and face recognition run on this computer.",
          details: [
            "The audio similarity model is never downloaded. Medior reads it from a medior-audio folder inside the visual similarity Model Cache Path, and work stops with an error naming the expected path when it is missing.",
          ],
        },
      ],
    },
    {
      title: "Model Downloads",
      entries: [
        {
          label: "Model Downloads",
          summary:
            "Lets visual similarity, face recognition, transcription, and translation each download uncached models from HuggingFace.",
          details: [
            "Each feature has its own setting, and all four are off by default.",
            "With a feature's setting on, a missing model is downloaded into its Model Cache Path the first time it is needed. With it off, that work stops with a message naming the setting to turn on.",
          ],
        },
        {
          label: "Model Cache Path",
          summary:
            "Each feature loads and downloads models only under its own folder, except face recognition, which uses visual similarity's.",
          details: ["A new folder needs the model there again."],
        },
      ],
    },
    {
      title: "Media Program Lookups",
      entries: [
        {
          label: "Lookups",
          summary:
            "When on, Medior looks up programs on TVDB, TMDB, TVMaze, and AniList. It starts turned off.",
          details: [
            "Lookups send program titles, years, program and person IDs, and the API keys of the sources that take them to api4.thetvdb.com, api.themoviedb.org, api.tvmaze.com, and graphql.anilist.co.",
            "Images and cast photos download from the sources' image servers, including image.tmdb.org for TMDB.",
            "While Lookups is off, every lookup and image download fails.",
          ],
        },
        {
          label: "API Keys",
          summary:
            "TVDB needs an API key, and TMDB needs its API Read Access Token, not the API Key.",
          details: [
            "The TVDB key, and the subscriber PIN for user-supported keys, are sent to log in. The TMDB token is sent with each request to api.themoviedb.org.",
            "TVMaze and AniList get no key.",
          ],
        },
        {
          label: "Episode Discussion",
          summary:
            "When on, opens a google.com search in your default browser for reddit, the program's name, and the episode label. It starts turned off, and the action is refused while it is off.",
          details: [
            "The episode label is the season and episode number, or text matched from the file name when the season has no number.",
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
            "With an Address set, Medior sends requests to that ComfyUI server and the MomoMax routes inside it.",
          details: [
            "The Address is blank by default, and every ComfyUI request fails while it is blank. It can be another computer, and the connection is secured when the address uses https.",
            "Images being upscaled, and the images, audio files, and whole videos used as job inputs, are uploaded to ComfyUI. Clips are cut by MomoMax from the video's path instead.",
            "New Job loads ComfyUI's frontend in a hidden window that can reach only the ComfyUI address.",
          ],
        },
        {
          label: "This Computer",
          summary:
            "An address on this computer lets Medior share its ffmpeg and its server with ComfyUI.",
          details: [
            "On this computer, Medior sends MomoMax its server's port and access key, and MomoMax deletes its copies of files Medior holds.",
            "For any other address, Medior sends neither its port nor its key.",
          ],
        },
      ],
    },
  ],
};
