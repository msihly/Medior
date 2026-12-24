import type { HelpTopic } from "./types";

export const FIND_DUPLICATES_TOPIC: HelpTopic = {
  icon: "ImageSearch",
  label: "Find Duplicates",
  sections: [
    {
      title: "Scanning the Library",
      entries: [
        {
          label: "Similarity Vectors and Index",
          summary:
            "The Similarity Search Index repair gives each image and video a fingerprint made from its thumbnail, and builds the index Find Duplicates needs from them.",
          details: [
            "Build Index runs the repair with Generate Missing Vectors, and Update Index does the same once files were vectorized after the last build. Neither starts while Repair Database is open or running.",
            "Searching needs the index, and the index needs at least 256 vectors. A vector stops counting once the file's checksum changes or its stored values are invalid, and Generate Missing Vectors replaces it.",
            "Files vectorized since the last build aren't found until the index is updated, which doesn't rebuild the whole index.",
          ],
        },
        {
          label: "Model Downloads",
          summary:
            "Lets Medior download the visual model from Hugging Face, and it is off by default.",
          details: [
            "Audio models are never downloaded and must already be in the medior-audio folder inside the Model Cache Path.",
          ],
        },
        {
          label: "Find Duplicates",
          summary:
            "Searches every image and video in the library and stores the matches at 90 percent similarity or higher.",
          details: [
            "Archived files, corrupted files, files with ComfyUI or Automatic1111 data, and files whose extension isn't one of the image or video extensions are never searched or grouped.",
            "Pausing keeps the search's position, and a search running when Medior closed comes back paused. Searching again after a search finished starts over and deletes the earlier matches and groups.",
          ],
        },
      ],
    },
    {
      title: "Reviewing Groups",
      entries: [
        {
          label: "Grouping",
          summary: "Groups are built from the stored matches once the search finishes or pauses.",
          details: [
            "Pause Grouping keeps the groups built so far reviewable, and the pause lasts across restarts until you resume it.",
          ],
          shot: "find-duplicates",
        },
        {
          label: "Similarity and Files Filter",
          summary:
            "Similarity is the lowest similarity a file can have to its group's kept file, from 90 to 100 percent. The Files filter limits which files can form groups, while the search still covers the whole library.",
          details: [
            "Every file in a group must pass the Files filter. Changing either rebuilds the groups from the stored matches without searching again.",
          ],
        },
        {
          label: "Created Nearby",
          summary:
            "Group within lists the files created within this many minutes of a group's files as Created Nearby.",
          details: [
            "Add Tags to Group and Create Collection from Group cover a group's files plus its Created Nearby files.",
          ],
        },
        {
          label: "Not Duplicates",
          summary: "Keeps the selected files out of their groups until either file changes.",
          details: ["Searching again keeps these pairs."],
        },
      ],
    },
    {
      title: "Keeping the Best File",
      entries: [
        {
          label: "Best Quality",
          summary:
            "Each group keeps the file with the most detail, and bulk selection never selects it.",
          details: [
            "Select All Duplicates selects every file except each group's Best Quality file and its variations, across all groups.",
            "At least one file must stay in each group, so selecting a group's last unselected file is refused.",
          ],
        },
        {
          label: "Variations",
          summary:
            "Edits and differently framed copies of the kept file are marked as variations, so Select All Duplicates skips them.",
          details: [
            "A file is a variation when its aspect ratio differs by more than 1 percent or enough areas of it changed.",
            "Smaller Block sizes catch smaller edits, and lower Thresholds catch subtler ones. Changing either rebuilds the groups.",
          ],
        },
        {
          label: "Archive",
          summary:
            "Archives the selected files in the background, always leaving at least one file in each group.",
          details: [
            "A group is skipped when a file changed after the search, it would be left with no file, a selected file isn't part of it, it is no longer part of the search, or its merge fails. The skipped groups and their reasons are reported when the archive ends.",
          ],
        },
        {
          label: "Merge into kept file",
          summary: "On by default, it moves the archived files' details onto the kept file first.",
          details: [
            "Tags, the higher rating, bookmarks, timelines, translations, collection and playlist places, and media program episodes carry over. The original name, description, ComfyUI and Automatic1111 data, and transcript fill in only where the kept file has none, as do saved faces when both files have the same proportions.",
            "A failed merge skips its group and nothing in it is archived. With the option off, the files are archived and nothing moves.",
          ],
        },
      ],
    },
    {
      title: "Finding Similar Files",
      entries: [
        {
          label: "Find Similar",
          summary: "Lists the files most similar to one file, ranked by similarity.",
          details: [
            "It makes the file's vector first when it is missing or out of date, and leaves out archived files.",
          ],
          shot: "find-similar",
        },
        {
          label: "Find Similar Audio",
          summary:
            "Finds files whose sound matches the section between the carousel's A and B marks.",
          details: [
            "Each result opens at the moment that sounds closest. Files without audio are refused.",
            "Audio vectors come from Generate Missing Audio Similarity Vectors in the Audio Analysis repair. Changing Window or Hop deletes the vectors made with the old settings for the current model and layer, and the Audio Analysis repair generates them again.",
          ],
        },
      ],
    },
  ],
};
