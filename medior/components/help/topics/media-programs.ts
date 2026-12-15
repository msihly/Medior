import type { HelpTopic } from "./types";

export const MEDIA_PROGRAMS_TOPIC: HelpTopic = {
  icon: "LiveTv",
  label: "Media Programs",
  sections: [
    {
      title: "Import Detection",
      entries: [
        {
          label: "Media Programs",
          summary: "Turns folders of episodes into programs and seasons while importing.",
          details: [
            "The Media Programs import option is off by default. With it on, the scan groups each folder of files into a program and a season and adds the files to that season as episodes. The collection made for each season folder is titled with the program's name and the season label.",
            "The default Type, Medium, and Language give every new program found in the scan its starting details. They are blank by default and only apply while the option is on. Their choices come from the Types, Mediums, and Languages lists.",
            "After the import adds the files, a program the import created is merged with any program that has the same name and year, unless their metadata links show they are different programs. A failed merge is logged and leaves the import complete. A program created while Lookups is on is also queued to be matched by name in the background.",
          ],
        },
        {
          label: "Program Folders",
          summary: "Decides which folder of an import is a program.",
          details: [
            "A folder chosen for import is treated as one program when it is itself a season folder, when a folder directly inside it is a season folder, or when it holds no folders at all. Otherwise it is treated as a library, and each folder directly below it is a program. In a library, folders named after a watch status, like Watched or Dropped, only group programs, and the program is the first folder below the last of them. Loose files in a library root or a status folder belong to no program.",
            "When the chosen folder is itself a season folder, the program is the folder above it. When it is a season folder inside a numbered season folder, like the Extras folder of Season 1, the program is two folders up. A program's name and year are read from its folder name, where a year from 1900 to 2099 written in parentheses or brackets is taken out of the name. A program whose folder name has no year takes one from its first episode's file name when that has one.",
            "Each folder is then checked against the library. A folder that was imported before belongs to its existing program. Otherwise it joins the one program with the same name whose year matches or is unset on either side. When several programs qualify, or the only one was kept apart from same-named programs, none is joined and the import creates its own.",
          ],
        },
        {
          label: "Season Folders",
          summary: "Turns the folders inside a program into seasons and numbers their episodes.",
          details: [
            "Every folder below the program folder becomes its own season, labeled with the folder names between the program and the files, joined with a dash. A season has a number only when its folder sits directly in the program folder and is named like S01, Season 1, Series 02, Cour 2, or Part 3. Extras, OADs, OVAs, and Specials folders are season 0. A Movies folder is season 0 too when the program has numbered TV seasons beside it, and an ordinary folder otherwise.",
            "Inside a season, episodes take their numbers from their file names when every file gives a different number, and are put in natural name order otherwise. Names recognized as episode numbers include S01E05, E05, EP05, Episode 5, a number after a dash with a space on each side, and a number after a hash sign. Adding files to a season that already has episodes places them at the numbers their names give when every added file gives a different free number, and after the last episode otherwise.",
            "A season is matched to the program's existing seasons by number first and by label second, so importing a later season into an existing program adds to it instead of starting a new one.",
          ],
        },
        {
          label: "Loose Episodes",
          summary: "Gives a season to files placed directly in the program folder.",
          details: [
            "Files directly in a program folder are given the season their names give, like S03E20, when every name that gives one agrees. Otherwise, when their episode numbers all come after the highest episode of the program's last numbered season, they continue that season, and otherwise they all start the season after it. A program without a numbered season starts at season 1.",
            "The last numbered season is read from the seasons scanned in the same import, the last season of the existing program when the folder was imported into it before, and the season folders on disk. Loose episodes are imported after the program's season folders, so they land last.",
            "Loose episodes are never imported as watched, even when the program's Watch Status marks its season folders watched, so they stay the next episodes to watch.",
          ],
        },
        {
          label: "Program",
          summary:
            "Chooses whether a scanned folder joins an existing program or becomes a new one.",
          details: [
            "A folder that was imported into a program before always goes to that program. Any other folder joins the program the scan matched by name and year unless you choose another program or New. Choosing New creates a separate program that is kept apart from programs with the same name from then on and is not merged with them after the import.",
            "The Name, Year, Type, Medium, and Language can be changed before importing. A name is required, and a year must be from 1800 to 9999. For an existing program, only the details you changed are written, and blank fields leave its saved details alone. A program found by name takes only the details it lacks.",
            "A new scan keeps the edits and choices made for the programs it finds again.",
          ],
        },
        {
          label: "Watch Status",
          summary:
            "Sets the status a program starts with and which imported episodes count as watched.",
          details: [
            "The Watch Status starts on the status of the nearest folder above the program that is named after one of the five statuses, and on Unwatched when there is none. Any status other than Unwatched imports the episodes in season folders as watched, and leaves loose episodes unwatched.",
            "Watching, Inactive, and Dropped are then set on the program itself. Watched is not set directly and follows from the episodes marked. Unwatched leaves an existing program's status alone.",
          ],
        },
      ],
    },
    {
      title: "Manager and Filters",
      entries: [
        {
          label: "Media Programs",
          summary: "Browses and manages every program with its watch progress and rating.",
          details: [
            "Create makes a program named Untitled Program. Page Size sets how many programs load per page, from 10 to 250, and defaults to 48. Default Sort defaults to Date Modified, descending. Programs sort by Date Created, Date Last Watched, Date Modified, Episode Count, Language, Medium, Name, Rating, Size, Type, Watch Status, or Year.",
          ],
        },
        {
          label: "Filter Menu",
          summary: "Narrows the programs by tags, name, counts, dates, and status.",
          details: [
            "Programs can be filtered by Genres, Cast, and Tags, by Name, by Episodes count, by a Rating comparison from 0 to 9, by a Year range, and by Date Last Watched, Date Created, and Date Modified ranges. Saved searches keep a set of filters under a name.",
            "The Name, Episodes, Rating, Year, and date filters are each optional or required. Required filters must all match, and optional ones match when any of them does. The Tags filter matches the tags carried by a program's episodes, since a program's tags are the tags of its episodes.",
            "Watch Status, Rewatching, Type, Medium, and Language filter by exclusion. Every value starts included, and excluding a value hides the programs that have it.",
          ],
        },
        {
          label: "Cast",
          summary: "Finds programs whose characters or people carry the chosen tags.",
          details: [
            "The Cast filter takes character and person tags. A program matches when its cast tags include them, and the required, optional, and excluded modes of tag filters apply. Cast tags are the character and person tags linked to a program's characters, which come from its metadata source or are linked by hand.",
            "Opening a tagged character or person, or choosing Show Programs for them, opens Media Programs filtered by that tag alone.",
          ],
        },
        {
          label: "Watch Status",
          summary: "Filters by the five watch statuses and by rewatching.",
          details: [
            "The statuses are Unwatched, Watching, Watched, Inactive, and Dropped. Rewatching is included unless you exclude it, which hides programs being rewatched and shows only the others.",
            "Set Watch Status sets the status of every selected program one at a time and stops at the first failure.",
          ],
        },
        {
          label: "Type, Medium, and Language",
          summary: "Filters by the program details chosen from your own lists.",
          details: [
            "The values come from the Types, Mediums, and Languages lists, plus None for programs without a value. The defaults are Show, Movie, Podcast, and Livestream for types, Animated and Live-Action for mediums, and English, Korean, Japanese, Chinese, French, Spanish, and German for languages.",
            "The same lists supply the choices for programs and for imports. A value removed from a list stays on the programs that already have it.",
          ],
        },
        {
          label: "Merge",
          summary: "Combines several programs into the most complete one.",
          details: [
            "Merging needs at least two programs and asks for confirmation. The kept program is the one with metadata first, then the one with more of a type, medium, and language, then the oldest. It keeps its own details and takes the ones it lacks from the others.",
            "Seasons that share a number, or else a label, combine their episodes, and a file stays in the first season that has it. Other seasons are added in order without their metadata, which a refresh downloads again. Watch and rewatch marks, genres, source folders, and title translations are combined, as are the marks on episodes without files of programs that share the kept program's seasons source. Hand-set ratings are kept, and saved rankings put the kept program at the best place any of the merged programs had.",
            "Metadata matches, part picks, sources cleared by hand, cast links, and the cast language come from the other programs when the kept one lacks them, leaving out the sources it cleared by hand. The merged programs are then deleted, and their episode files stay in the library. The kept program's metadata is queued to refresh when it has any.",
          ],
        },
        {
          label: "Delete",
          summary: "Removes programs without deleting their episode files.",
          details: [
            "Delete asks for confirmation and then removes the programs and their downloaded images. Episode files stay in the library, along with any collections that hold them.",
            "The deleted programs' tags are removed from their episodes, and the tags themselves stay. Deleted programs also drop out of rankings.",
          ],
        },
      ],
    },
    {
      title: "Programs and Seasons",
      entries: [
        {
          label: "Program Editor",
          summary: "Edits a program's name, details, status, and rating.",
          details: [
            "The name, Watch Status, rating, year, Type, Medium, and Language can be changed. The year must be from 1800 to 9999, and choosing None on a detail clears it. A program's genres are its own genre tags followed by the source's genres.",
            "Ratings are averaged from the rated episodes, and a season's rating from its own, until you set one by hand. Clearing a hand-set rating returns it to the average. Closing the editor waits until a running save finishes.",
          ],
        },
        {
          label: "Seasons",
          summary:
            "Adds, renames, reorders, splits, marks, matches, and removes a program's seasons.",
          details: [
            "The season actions are Add Season, Copy Collections as Seasons, Rename, Rate, Move Earlier, Move Later, Split by File Names, Mark Watched, Mark Unwatched, Match Metadata, and Remove From Program. Mark Watched and Mark Unwatched apply to every chosen season. Removing a season or an episode keeps the files in the library.",
            "A season can be matched on its own, apart from the program, which is how a movie grouped under a series gets its own poster, title, and description. A season's metadata is taken from the source season with the same number, or from its position when no season is numbered. Unnumbered seasons beside numbered ones match none.",
          ],
        },
        {
          label: "Episodes",
          summary: "Plays, marks, reorders, numbers, adds, moves, and removes a season's episodes.",
          details: [
            "Playing an episode plays it in the carousel through every episode in order. An episode is reported as Missing when its file is gone from disk, Archived when its file is archived, Conflict when files share its number, and Unmatched when the source lists no episode at its number.",
            "Episodes can be labeled by number alone or with their season, which defaults to the season form, and sorted without renumbering them, which defaults to Number, ascending.",
            "The episode actions are Mark Watched, Mark Unwatched, Mark Missing Episodes Skipped, Move Earlier, Move Later, Number Selected Episodes, Add Episodes From Library, Move to Season, and Remove From Season. Moving an episode takes it into a free number or swaps it with the unselected episodes at that number, and it stops at episode 1.",
          ],
        },
        {
          label: "Missing Episodes",
          summary: "Tracks episodes the metadata source lists that the program has no file for.",
          details: [
            "Once metadata is loaded, every episode the source lists at a number none of the season's files have counts as missing. Mark Watched records that you watched it elsewhere, Mark Unwatched clears the mark, and Mark Missing Episodes Skipped skips it.",
            "These marks count toward the program's status. A program finishes once its files are all watched and its missing episodes are each watched elsewhere or skipped. Skipped episodes count toward neither the total nor the watched count.",
            "Missing episodes offer Translate Title when the source gave them a title, and Episode Discussion. Playing, opening, and file information need the file, so they don't apply. The marks are kept by the source's season and episode numbers.",
          ],
        },
        {
          label: "Missing Seasons",
          summary: "Tracks seasons the source lists that the program has no files for.",
          details: [
            "Numbered seasons the source lists that the program has none of count as missing, after the program's own seasons, and all their episodes are missing. Mark Watched and Mark Unwatched work on them directly, and the other season actions work without a file.",
            "Renaming, rating, moving, or matching a missing season stores it first as a season without files, at the place where its source number belongs among the other seasons. Closing Match Metadata without choosing a match leaves it missing. A stored season without files still counts its episodes as missing.",
            "A program whose episodes all lack files still finishes the way a program with files does, once each episode is watched elsewhere or skipped.",
          ],
        },
        {
          label: "Number Selected Episodes",
          summary: "Renumbers the selected episodes by counting up or from their file names.",
          details: [
            "Count Up makes the selected episodes consecutive from a first number. The other episodes keep their numbers where those are free and otherwise move to the next free number. From File Names takes the number in each file's name, counted across seasons when the names give several, and subtracts the amount in Subtract From File Names.",
            "From File Names is meant for a set named in one run across seasons, so that 13 to 24 becomes 1 to 12 with an amount of 12. Files whose names give the same number share it, and files whose names give none go last. Episode numbers start at 1.",
          ],
        },
        {
          label: "Add Episodes From Library",
          summary: "Adds files already in the library to a season.",
          details: [
            "The chosen files are added at the numbers their names give when each gives a different free number, and after the season's last episode in name order otherwise. A file already in the season is skipped, and a file that is in another season of the program moves out of it into this one.",
            "It only adds to a season that has files, so it is unavailable for a season without files.",
          ],
        },
        {
          label: "Split by File Names",
          summary: "Moves episodes into the season their file names give.",
          details: [
            "After confirmation, each episode of the chosen seasons moves into the season and episode number its file name gives, like S02E05. Seasons the program lacks are added after the last one numbered before them, and seasons the move empties are removed. Episodes given one number share it, and those given episode 0 go last.",
            "Nothing moves when no file name gives a season or when every episode is already where its name puts it. The action applies to the current season together with every chosen season.",
          ],
        },
        {
          label: "Copy Collections as Seasons",
          summary: "Copies collections into new seasons of the program.",
          details: [
            "Each chosen collection's files are copied into a new season in the collection's order, labeled with its title minus the program name and a dash when it starts with them. The collections themselves are left as they are.",
            "A copied season's number is read from its label. A copied Movies season beside TV seasons becomes season 0. A hand-set collection rating is kept on the new season. When the program already has metadata, it is refreshed afterward so the new seasons get theirs.",
          ],
        },
      ],
    },
    {
      title: "Watch Tracking",
      entries: [
        {
          label: "Watch Status",
          summary:
            "Records whether a program is unwatched, in progress, finished, inactive, or dropped.",
          details: [
            "A program's status is Unwatched, Watching, Watched, Inactive, or Dropped, and sorting by status follows that order. It is set by hand, by import, or by marking episodes.",
            "Marking episodes moves the status on its own. The first watched episode of an Unwatched program makes it Watching, and marking every episode, and every missing episode watched elsewhere or skipped, makes it Watched. Marking an episode watched on an Inactive or Dropped program also makes it Watching. Unmarking the last watched episode, when no missing episode is watched elsewhere, returns a Watching or Watched program to Unwatched. Unmarking one episode of a Watched program reopens it as Watching, and new episodes added to a Watched program do the same when some are watched. Unmarking leaves Inactive and Dropped as they are.",
            "Setting a program to Watched marks all of its episodes watched, and its missing episodes as watched elsewhere unless they were skipped. The Date Last Watched sort and filter use the time of the latest watched mark.",
          ],
        },
        {
          label: "Mark Watched",
          summary: "Marks episodes or whole seasons as watched, by hand or by playing them.",
          details: [
            "Mark Watched and Mark Unwatched work on the selected episodes or the chosen seasons. Playing an episode in the carousel marks it watched once playback passes 90 percent of its length, in every program that holds the file. After a failed save, the mark is tried again once 30 seconds have passed if playback is still past that point.",
            "A watched episode is skipped when looking for a continue point.",
          ],
        },
        {
          label: "Rewatching",
          summary: "Starts a fresh round of marks on a program that is already watched.",
          details: [
            "Only a Watched program can start a rewatch, and starting one on any other program is refused. A rewatch begins with no episodes marked. Marks apply to the rewatch while it is active, and the program keeps its Watched status.",
            "Marking every episode of the rewatch finishes it. The program's Rewatched count goes up by one, the marks are cleared, and the status is Watched. Stop Rewatching discards the marks of the current rewatch.",
          ],
        },
        {
          label: "Continue Watching",
          summary: "Continues an unfinished episode from the latest PotPlayer bookmark.",
          details: [
            "PotPlayer saves a video's bookmarks in a bookmark file beside the video, named like it. Medior reads the last bookmark in each unwatched episode's file, and a program continues from the episode whose bookmarks were saved most recently. A bookmark file that cannot be read is logged and skipped.",
            "Continue opens a playlist of up to 100 episodes, starting with that one, in the Video Player program at the bookmark's time, passing the Seek Arguments, which default to /seek={seconds}. Without a Video Player program set, the playlist opens from the start in Windows' default program.",
            "The PotPlayer Bookmarks option for Continue Watching is on by default, and turning it off stops Continue Watching from reading bookmarks. The PotPlayer Bookmarks import option, also on by default, copies each video's bookmark file next to its stored copy and removes it from the source when sources are deleted on import.",
          ],
        },
      ],
    },
    {
      title: "Matching Metadata",
      entries: [
        {
          label: "Match Metadata",
          summary: "Searches the sources and links a program or season to a result.",
          details: [
            "A search looks for a title in a year, in one source, and can be limited to movies or series and sorted by best match, newest, or oldest. Opening Match Metadata searches for the program's name on its own, the way automatic matching does. With a saved match it searches that source, and otherwise it tries each source in Source Order until one has a result of the program's kind, searching the year first and then without it. Programs with several TV seasons, or with a TV season and a Movies season, are matched to series. Otherwise a program typed Movie matches movies and one typed Show matches series.",
            "Choosing a result saves it as the program's match in that source and reloads the metadata. A program matched in other sources first asks in Clear Other Matches whether to keep or clear them, and cancelling saves nothing. Clearing a source's match removes it, and a program's metadata is removed once no match is left. A season's own match is cleared the same way.",
          ],
        },
        {
          label: "Source Order",
          summary: "Decides which source supplies each part of a program's metadata.",
          details: [
            "Source Order defaults to TVDB, TMDB, TVMaze, and AniList. A program is matched in every source, and each part of its metadata comes from the first source in the order that has that part.",
            "The parts are Covers, Details, Seasons, and Cast. Each part can be picked from any source the program is matched in, which reloads the metadata from it, and Default returns the part to Source Order. A pick whose source is no longer usable falls back to Default.",
            "TVDB and TMDB are skipped until their keys are set. The cast comes from the first source whose cast has actors in the program's language, or in the details source's language when the program has none. A source that fails to load is logged and left out, unless a part would have come from it, which keeps the saved metadata and reports the error instead.",
          ],
        },
        {
          label: "Clear Other Matches",
          summary: "Chooses whether a new match replaces the matches in the other sources.",
          details: [
            "It applies when a result is chosen for a program already matched in other sources. Keep saves the match and leaves the others, so parts keep coming from them while they are picked or earlier in Source Order. Clear removes the others' matches, picks, and name matching, so the chosen source supplies everything.",
            "A source cleared by hand stays unmatched by name until you choose a match in it again, so refreshing never restores it.",
          ],
        },
        {
          label: "Refresh Metadata",
          summary: "Recalculates a program from its episodes and reloads its source details.",
          details: [
            "Refresh recalculates the episode count, size, rating, tags, poster, and seasons from the program's current episodes, and drops episodes whose files left the library. With Lookups on, it also queues a background load. Programs without a match are matched by name in every usable source that is not cleared. Matched programs reload their metadata, which gives new seasons and episodes theirs.",
            "The queue loads one program at a time and waits while a program's import is unfinished, so its metadata and images load once. Turning Lookups off drops the queue. A match left waiting by an import is tried again when Medior's background work starts. A match that finds nothing stops waiting, and one that fails keeps waiting.",
            "A load that finished after another load, a clear, or a match you chose by hand is discarded rather than saved. The metadata changes only after every image is downloaded, and the old images are then deleted.",
          ],
        },
        {
          label: "Stills and Posters",
          summary: "Downloads images with the metadata for programs, seasons, episodes, and cast.",
          details: [
            "A load downloads the program's poster and backdrop, each season's poster, the stills of every episode the source lists, including missing ones, and the photos of characters and people in the cast. Four images download at a time, each with a 60 second limit, and one that fails is logged and left empty.",
            "Images go into a new folder for each load inside a file storage location, which needs about 200 MB free. A load is refused while a storage swap or move is running, and the images download after it finishes. A season's poster falls back to the program's, and a program without a downloaded poster uses its first episode's thumbnail.",
          ],
        },
        {
          label: "Translate Title",
          summary: "Translates the source's episode titles into the language set for translation.",
          details: [
            "Translate Title applies to episodes and missing episodes whose source gives a title. It translates that episode's title, and the other selected episodes' titles when it is among them, in number order, as one background job on the server. Titles sent while a job runs join it.",
            "Episode titles can be shown as the original or the translation. Translate Again replaces stored translations. Translations are saved in batches, so a stopped job keeps what it finished.",
            "Translation uses the Translation settings. Target Language defaults to English and Quantization to Q4. Model Downloads is off by default and downloads uncached models from HuggingFace when turned on. A translation is kept with the title it translates, so a title the source later changes stays untranslated until translated again.",
          ],
        },
        {
          label: "Episode Discussion",
          summary: "Opens a Google search for an episode's Reddit discussion.",
          details: [
            "Episode Discussion opens the default browser on a Google search for the word reddit, the program's name, and the episode as S##E## from its season and episode numbers. An episode in a season without a number uses the episode its file name gives, or the program's name alone.",
            "It sends the program name and episode to Google and is off by default. The Episode Discussion setting turns it on. While it is off, Episode Discussion reports an error instead of opening anything.",
          ],
        },
      ],
    },
    {
      title: "Lookups and Keys",
      entries: [
        {
          label: "Lookups",
          summary: "Allows Medior to contact the metadata sources, which is off by default.",
          details: [
            "With Lookups on, Medior sends program titles, years, program and person IDs, and API keys where a source takes them to TVDB, TMDB, TVMaze, and AniList, and downloads images and cast photos from their servers. Nothing is sent while it is off.",
            "The setting is checked on every request, including each retry and each wait for a rate limit, so turning it off stops work already queued. Searching in Match Metadata is unavailable while it is off, and saving a match, a pick, or a season match that would reload metadata is refused. A program imported while Lookups is off never waits for a match, so turning it on later does not match it unasked.",
            "Requests time out after 30 seconds. A source that answers with a rate limit is retried after the time it asks for, or 10 seconds, up to four attempts, and other failures report the HTTP status.",
          ],
        },
        {
          label: "TVDB",
          summary: "A source for series and movies that needs an API key.",
          details: [
            "TVDB is searched by title with the year added, and returns series and movies. Medior signs in with the TVDB API Key and optional TVDB PIN, and renews the login after 28 days or when the credentials change. A failed login is tried again by the next request.",
            "TVDB's cast lists leave out some person details, so each new person tagged from them costs one more request for their full birth date, gender, and tags, which the Person Ethnicity Field uses. This request is made only with Lookups on.",
          ],
        },
        {
          label: "TMDB",
          summary: "A source for series and movies that needs a read access token.",
          details: [
            "TMDB is searched across everything, keeping only movies and series, and its requests carry the TMDB Token as a bearer token. Seasons are loaded four at a time. Each new person tagged from its cast costs one more request for their birth date.",
            "Of TMDB's cast, in billing order, the first TMDB Main Cast people count as main cast. It defaults to 10.",
          ],
        },
        {
          label: "TVMaze",
          summary: "A source for series that needs no key.",
          details: [
            "TVMaze is searched by show name and only returns series. It needs no key, so it is always usable once Lookups is on.",
            "It is third in the default Source Order, so it supplies a part only when TVDB and TMDB have none, or when it is picked for that part.",
          ],
        },
        {
          label: "AniList",
          summary: "A source for anime that needs no key.",
          details: [
            "AniList is searched by title, and a result with the Movie format is a movie. Its seasons are followed through sequels, up to 30 of them, and its characters are read with their voice actors, up to four pages per season and 100 characters per program.",
            "It needs no key, and it is the last source in the default order.",
          ],
        },
        {
          label: "TVDB API Key",
          summary: "The key TVDB needs before it can be used.",
          details: [
            "It is blank by default. Without it, TVDB is left out of Source Order and cannot be searched, and a program matched in TVDB keeps its saved match without reading it.",
          ],
        },
        {
          label: "TVDB PIN",
          summary: "The subscriber PIN a user-supported TVDB key needs.",
          details: [
            "It is blank by default and only for user-supported keys. When it is blank, the PIN is left out of the login completely, which is what TVDB expects for other keys.",
          ],
        },
        {
          label: "TMDB Token",
          summary: "The API Read Access Token TMDB needs.",
          details: [
            "It takes the API Read Access Token from TMDB's API settings, not the API Key, and is blank by default. Without it, TMDB is left out of Source Order and cannot be searched.",
          ],
        },
      ],
    },
    {
      title: "Cast and Rankings",
      entries: [
        {
          label: "Characters",
          summary: "Links the program's characters to the people who play them.",
          details: [
            "A program has characters when its metadata has a cast. When several voice languages exist, the cast language decides which people are shown for each character. It is saved on the program and defaults to the program's own language, or else the cast's first.",
            "A tagged character or person leads to every program whose cast includes them. An untagged one can be linked to a tag or given a new one, one at a time or for every character at once.",
            "Tags are made automatically for the main cast as metadata loads, once the Cast settings name where they go. Those you linked or unlinked by hand keep their links through refreshes.",
          ],
        },
        {
          label: "Cast Tags",
          summary: "Links, changes, creates, and unlinks the tags of characters and people.",
          details: [
            "A tagged character or person can show their programs, change their tag, or unlink it. An untagged one can link a tag or, when the Cast settings allow it, create one. Linking a tag also makes it stand for that character or person in the metadata source, so other programs match it. Unlinking removes them from every tag, so a tag matched by name stops standing for them.",
            "A character's tag is created under the Character Category with the program's tag as a parent, and the people who play them in the cast language are listed in the Played By Field. A person's tag is created under the Person Category with their birth date, gender, and ethnicity filled where the source gives them. Creating a person's tag needs only the Person Category.",
          ],
        },
        {
          label: "Cast Settings",
          summary: "Decides where program, character, and person tags are made.",
          details: [
            "The Cast settings are Program Category, Tag Labels, Character Category, Played By Field, Character Gender Field, Person Category, Person Gender Field, Person Ethnicity Field, and TMDB Main Cast. All the tag settings are blank by default, and TMDB Main Cast is 10, from 1 to 100. Tags for characters need the Character Category, the Person Category, the Played By Field, and a program tag.",
            "Played By Field is the character category's field that holds who plays each character. The gender fields are filled on new tags with the tag named like the source's gender, and Person Ethnicity Field with the field's tags named like the person's TVDB tags.",
          ],
        },
        {
          label: "Program Tag",
          summary: "Links a program to the tag its episodes carry and its characters sit under.",
          details: [
            "A program links to one tag, and changing it moves the program's episodes to the new tag. A tag created for a program is made under the Program Category.",
            "Saving a new Program Category links every program without a tag to one, as a background job. Each tag is named by the Tag Labels pattern for the program's type, where {name} stands for the program's name, or by the bare name when its type has none. Episodes carry the tags of the programs that hold them and lose them when they leave, and Delete removes the program's tag from its episodes without deleting the tag.",
          ],
        },
        {
          label: "Rankings",
          summary: "Orders the programs a search matches by hand and saves the order.",
          details: [
            "Rankings have their own filters and sort, which includes Custom. Custom uses the order saved with the selected saved search, with programs new to it first, and the other sorts rank the matched programs in that sort's order.",
            "Move Up and Move Down move the selected programs by one place, or by the amount set in Delta, and the moved order counts as unsaved. Programs with no saved place are ordered by rating until you rank them. Rankings have their own Page Size, which defaults to 48, and Default Sort, which defaults to Custom, ascending.",
            "Rankings cover every program the filters match and keep their unsaved order while you switch back to the manager. Deleted programs drop out of the order.",
          ],
        },
        {
          label: "Save Order",
          summary: "Stores the ranking order with a saved search.",
          details: [
            "Save Order needs a selected saved search and an order that differs from the one saved with it. It writes the order, and the filters it was searched with, to that saved search, which then opens in that order under the Custom sort. Filters that are not saved as a saved search have nowhere to keep an order.",
            "Cancel asks whether to discard the unsaved order and then restores the order as last searched or saved. Searching again replaces the loaded order. Saving is refused when a different saved search is selected than the one the order was loaded from.",
          ],
        },
        {
          label: "Export Ranking",
          summary: "Draws the top programs as one PNG image grid.",
          details: [
            "The grid holds the top columns times rows programs in ranked order, each with its downloaded poster or its first episode's image. Columns and rows are from 1 to 12, width from 240 to 4096 pixels, and gap from 0 to 100 pixels. Rank, Name, Details, Gradient, and Rating choose what each tile carries, and Details adds the year, type, medium, and language.",
            "Image Shape is Auto, which stacks as many rows of the Tile Shape as the programs need, or a phone shape of 9:16, 9:18, 9:19.5, or 9:20 that stretches the chosen rows to fill it. Tile Shape is Poster 2:3, Portrait 3:4, Square 1:1, or Widescreen 16:9, and is only used with Auto. Gradient shades the foot of each tile behind its name and details.",
            "Save PNG writes the full size to a file named after the Title by default. Images that cannot be read are left empty with a warning, tiles must be at least 40 pixels wide, and with a phone shape also 40 pixels tall, and an image larger than 50 million pixels is refused. The options are kept for the next export, with defaults of Poster, 4 columns, 3 rows, 1080 wide, gap 8, Auto, and every option but Details on.",
          ],
        },
        {
          label: "Hotkeys",
          summary: "Rates and selects programs and episodes from the keyboard.",
          details: [
            "The Media Programs hotkeys are Rate 1 through Rate 9 and Select All in View, which default to the keys 1 through 9 and Ctrl+A. They apply to programs, rankings, and the episodes of a program.",
            "A rating key rates the one selected program or episode, and does nothing when none or several are selected. Select All in View selects every item in the view.",
          ],
        },
      ],
    },
  ],
};
