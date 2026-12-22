import type { HelpTopic } from "./types";

export const MEDIA_PROGRAMS_TOPIC: HelpTopic = {
  icon: "LiveTv",
  label: "Media Programs",
  sections: [
    {
      title: "Importing Programs",
      entries: [
        {
          label: "Media Programs Import Option",
          summary:
            "Turns folders of episodes into programs and seasons while importing, with each folder a season of a program and its files episodes.",
          details: [
            "A scanned folder joins the program it was imported into before, or the one program matching its name and year. Choose another program or New to override the match, and New keeps the program apart from same-named programs from then on.",
            "After the import, a new program is merged with any program of the same name and year, unless their metadata links show they are different. A program created while Lookups is on is also queued to be matched by name in the background.",
          ],
        },
        {
          label: "How Folders Are Recognized",
          summary:
            "A chosen folder is one program when it holds no folders or when it or a folder directly inside it is a season folder.",
          details: [
            "Otherwise it is a library, and each folder directly below it is a program. Folders named after a watch status, like Watched or Dropped, only group programs.",
            "Folders directly in the program folder named like S01 or Season 1 get that number, and Extras, OADs, OVAs, and Specials are season 0.",
            "A program starts on the status of the nearest watch status folder above it, or Unwatched. Any status other than Unwatched imports the episodes in season folders as watched.",
          ],
        },
        {
          label: "Episode Numbers",
          summary:
            "Episodes take their numbers from their file names when every file gives a different number, and natural name order otherwise.",
          details: [
            "Files added to an existing season go at their named numbers when those are all different and free, and after the last episode otherwise.",
            "Files directly in a program folder join the season their names give, like S03E20, when every name that gives one agrees. They are imported last and never as watched.",
          ],
        },
      ],
    },
    {
      title: "Managing Programs",
      entries: [
        {
          label: "Merge",
          summary: "Combines two or more programs into the most complete one after confirmation.",
          details: [
            "The kept program is the one with metadata first, then the one with more of a type, medium, and language, then the oldest, and it takes only the details it lacks.",
            "Seasons sharing a number or label combine. Watch marks, genres, and title translations are combined, and hand-set ratings are kept.",
            "Deleting or merging programs and removing seasons or episodes leaves the files in the library.",
          ],
        },
        {
          label: "Fixing Episode Order",
          summary:
            "Number Selected Episodes, Split by File Names, and Move Earlier or Later repair numbering.",
          details: [
            "Split by File Names moves each episode into the season and number its name gives, like S02E05, adding missing seasons and removing emptied ones.",
          ],
        },
        {
          label: "Missing Episodes and Seasons",
          summary:
            "Episodes and numbered seasons the metadata source lists but you have no files for.",
          details: [
            "Mark them watched elsewhere, unwatched, or skipped. Skipped episodes count toward neither the total nor the watched count.",
            "Missing seasons sit among the others by season number. Renaming, rating, moving, or matching one, or moving a season past it, stores it as a season without files, which stays marked Missing.",
          ],
        },
      ],
    },
    {
      title: "Tracking What You Watch",
      entries: [
        {
          label: "Watch Status",
          summary:
            "Unwatched, Watching, Watched, Inactive, or Dropped, set by hand or moved by marking episodes.",
          details: [
            "The first watched episode makes a program Watching. Marking every episode, with each missing episode watched elsewhere or skipped, makes it Watched.",
            "Playing an episode in the carousel marks it watched once playback passes 90 percent, in every program that holds the file.",
          ],
        },
        {
          label: "Rewatching",
          summary:
            "Starts a fresh round of marks on a Watched program and is refused on any other.",
          details: [
            "The program stays Watched. Marking every episode finishes the rewatch, raises the Rewatched count, and clears the marks.",
          ],
        },
        {
          label: "Continue Watching",
          summary:
            "Resumes from the PotPlayer bookmark saved most recently among a program's unwatched episodes.",
          details: [
            "Without a Video Player program, the playlist opens from the start in Windows' default program.",
            "The PotPlayer Bookmarks import option copies each bookmark file next to the stored video and removes it from the source when sources are deleted on import.",
          ],
        },
      ],
    },
    {
      title: "Matching Metadata",
      entries: [
        {
          label: "Lookups",
          summary:
            "Allows Medior to contact TVDB, TMDB, TVMaze, and AniList, and is off by default.",
          details: [
            "With it on, Medior sends program titles, years, program and person IDs, and API keys to those sources, and downloads images and cast photos from their servers.",
            "Nothing is sent while it is off, and turning it off stops queued work. Searching is unavailable, and saving a match, a pick, or a season match that would reload metadata is refused.",
          ],
        },
        {
          label: "Match Metadata",
          summary: "Searches a source and links a program or season to the result you choose.",
          details: [
            "Covers, Details, Seasons, and Cast each come from the first source in Source Order that has them. A source without its key is left out of Source Order and cannot be searched.",
            "A source cleared by hand stays unmatched, even through refreshes, until you choose a match in it again.",
            "A part can be picked only from matched sources. Keeping the other matches when adding one leaves Match Metadata open so you can pick parts from it.",
          ],
        },
        {
          label: "Refresh Metadata",
          summary:
            "Recalculates a program from its current episodes and reloads its source details when Lookups is on.",
          details: [
            "Only a program without any match searches the sources for one. A matched program reloads its matches without gaining new ones.",
            "Episodes whose files left the library are dropped. Old images are deleted only after the new ones download.",
            "A metadata load is refused while a storage swap or move runs.",
          ],
        },
        {
          label: "Episode Discussion",
          summary:
            "Opens a Google search for an episode's Reddit discussion in your default browser.",
          details: [
            "It sends the program name and episode to Google. It is off by default and reports an error until you turn on its setting.",
          ],
        },
      ],
    },
    {
      title: "Cast, Tags, and Rankings",
      entries: [
        {
          label: "Characters",
          summary: "Links a program's characters and the people who play them to your tags.",
          details: [
            "Linking a tag makes it stand for that character or person in other programs too. Links set or removed by hand survive refreshes.",
            "Main cast tags are made automatically as metadata loads, once the Cast settings name where they go.",
          ],
        },
        {
          label: "Program Tag",
          summary: "The tag a program's episodes carry and its characters sit under.",
          details: [
            "Changing a program's tag moves its episodes to the new tag, and episodes lose the tag when they leave the program. Deleting a program removes its tag from its episodes, but the tag itself stays.",
            "Saving a new Program Category tags every untagged program in the background.",
          ],
        },
        {
          label: "Rankings",
          summary: "Orders the programs a search matches by hand.",
          details: [
            "Custom groups programs by whole-number rating, highest first and unrated last, and descending reverses the list. Moves stay within a group, and picking a saved search applies only its filters.",
            "Within a group, programs without a place come first, in the saved search's sort or by rating, then the rest in the one ranking every search shares. A program whose rating moves it to another group loses its place.",
            "Save Order stores the shown order. With filters, the shown programs fill the places they held, plus a new place after the last of those for each program placed for the first time.",
          ],
          shot: "media-program-rankings",
        },
      ],
    },
  ],
};
