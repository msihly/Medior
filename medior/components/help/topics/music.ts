import type { HelpTopic } from "./types";

export const MUSIC_TOPIC: HelpTopic = {
  icon: "LibraryMusic",
  label: "Music",
  sections: [
    {
      title: "Library Tabs",
      entries: [
        {
          label: "Tracks",
          summary: "Lists every audio file that has an artist or album as a track.",
          details: [
            "An audio file becomes a track when its import or refresh reads an artist or an album from its tags or name. An audio file that gives neither stays an ordinary file outside the music library. A track without a title goes by its original file name.",
            "Playing a track queues every track the filters match, in their sort order, and starts from that track.",
          ],
        },
        {
          label: "Artists",
          summary: "Groups tracks under the artists their tags credit.",
          details: [
            "An artist exists while at least one track credits it. It is created with its first track and deleted with its last. A credit naming several artists lists the track under each of them, and a track with an album but no artist goes under Unknown Artist.",
            "A track is listed under its album artists first, then its main artists, then its featured artists when List Featured Artists is on. Names match without regard to case and spacing, and an artist's name is the spelling most of its tracks use. Its cover comes from its latest album with cover art, or else from another of its tracks.",
            "An artist's tracks play oldest album first, each album in disc and track order, with tracks outside any album last. Its album count includes only the albums it is the first credited artist of. Its track count, length, size, and rating, the average of its rated tracks, follow its tracks as they change.",
          ],
        },
        {
          label: "Albums",
          summary: "Groups tracks by their album tag under the first artist credited.",
          details: [
            "An album is the set of tracks with the same album name under the same first artist, so two artists' albums with one name stay apart. The first artist is the first album artist when the tags give one. Album names match without regard to case and spacing.",
            "Its tracks are ordered by disc, then track number, with unnumbered tracks after the numbered ones by title, and tracks without a disc number count as disc 1. Its name, artist, and year are the most common among its tracks, and its cover comes from its first track with cover art.",
            "Its track count, length, size, and rating, the average of its rated tracks, follow its tracks as they change.",
          ],
        },
        {
          label: "Playlists",
          summary: "Ordered lists of tracks that you make or import.",
          details: [
            "A playlist holds only audio and video files, each at most once, in the order you set.",
            "Deleting a file from the library drops it from every playlist, and a file merged into another as a duplicate is replaced by that file in every playlist. A playlist's track count, length, size, and rating, the average of its rated tracks, follow its tracks as they change.",
          ],
        },
        {
          label: "Filter Menu",
          summary: "Narrows each tab by its tags, names, counts, ratings, and dates.",
          details: [
            "Tracks filter by Tags, Rating from 0 to 9, Duration, Original File Path, and Date Imported. Artists, albums, and playlists filter by Name, Rating, a Tracks count, Date Created, and Date Modified. Albums also filter by Artist name and a Year range, and artists by an Albums count.",
            "Each filter other than Tags is either required or optional. A result has to match every required filter and, when any optional filter is set, at least one of the optional ones.",
          ],
        },
        {
          label: "Show as List",
          summary: "Switches tracks between cards and rows.",
          details: [
            "The Tracks tab starts as cards, and the choice is remembered between sessions. Album, artist, and playlist pages keep a separate choice, which starts as a list and is also remembered.",
          ],
        },
      ],
    },
    {
      title: "Importing Music",
      entries: [
        {
          label: "Music",
          summary: "Reads each imported audio file's tags into a track.",
          details: [
            "Music is on by default. The tags are read from the file's container and its audio stream, taking the first non-empty value found for each name. Album artist is read from album_artist, albumartist, or album artist, the year from the first four-digit number in date, year, or originaldate, and disc and track numbers from their leading number, so 3/12 is track 3.",
            "Before importing, the import editor reads the tags of each new audio file, one after another in disk order, to preview its music. A file whose tags and name give no artist or album imports as a file without music.",
            "Files keep the music options they were imported with, so a refresh reads their music the same way again. A file imported with Music off has no music read, refreshes included.",
          ],
        },
        {
          label: "Parse Name",
          summary: "Fills a missing artist or title from the file name.",
          details: [
            "Parse Name is on by default and works only with Music on. It reads the name the file was imported under, without its extension, with the Name Pattern, and uses what it finds only where the tags have no artist or no title.",
            "A name that gives a number where the artist would be is a track number, not an artist. The name's title is used only when the name's artist is the track's artist or the name gave a track number in its place.",
          ],
        },
        {
          label: "Name Pattern",
          summary: "The shape of file names that Parse Name reads.",
          details: [
            "Name Pattern defaults to {artist} - {title}. Spaces in the pattern match any spacing, and a dash matches a hyphen, an en dash, or an em dash. Each variable takes as little of the name as the rest of the pattern allows, so the title takes everything after the first dash.",
            "A name that does not match the pattern gives nothing. The pattern applies to new imports and to files refreshed afterward.",
          ],
        },
        {
          label: "Ignore Album Tags",
          summary: "Leaves album, album artist, disc, and track tags out of the import.",
          details: [
            "Ignore Album Tags is off by default and works only with Music on. With it on, every track is a loose track under its artists, so those artists have no albums.",
          ],
        },
        {
          label: "List Featured Artists",
          summary: "Lists a track under the artists featured in its credit too.",
          details: [
            "List Featured Artists is off by default and works only with Music on. A credit with ft., feat., or featuring after a space is split at that word. The names before it are the main artists, and the names after it are listed too only with this on.",
            "Names are split at commas, and at ampersands, an x, and vs. between spaces. The album is always listed under the first artist, which is the first album artist when the tags give one.",
          ],
        },
        {
          label: "Artists Kept Whole",
          summary: "Names that are never split into several artists.",
          details: [
            "Artists Kept Whole is empty by default. A name on it, like Above & Beyond, stays one artist when it appears alone or inside a longer credit. Names match without regard to case, extra spacing, and Unicode forms.",
            "The list applies to files imported or refreshed afterward.",
          ],
        },
        {
          label: "Artist Category",
          summary: "Links every artist to a tag that their tracks carry.",
          details: [
            "Artist Category is blank by default. Each track imported or refreshed gets the tags of the artists it credits. An artist uses the tag already linked to it. Without one, and only with a category set, it uses an existing tag with its name as label or alias that stands for no other artist, or else a new tag made under the category. A new tag whose name is taken gets a number after it, as in Name (2).",
            "Saving a new category starts a background job that links every artist and tags all of its tracks. Only imports, refreshes, and that job add artist tags, so an artist tag removed from a track stays removed until one of them runs for it again.",
          ],
        },
        {
          label: "Ratings From Tags",
          summary: "Takes the rating a player saved in an MP3-style tag.",
          details: [
            "When an audio file is imported or refreshed, and Medior has no rating for it, the first popularimeter frame of its ID3v2.3 or ID3v2.4 tag with a rating byte above zero is read. The byte is matched to the closest of the known values, where 13 is a rating of 1, 1 is 2, 54 is 3, 64 is 4, 118 is 5, 128 is 6, 186 is 7, 196 is 8, and both 242 and 255 are 9.",
            "A file with a rating already in Medior keeps it, and a file without such a tag stays unrated. The rating is then used like any other, so a track's rating feeds the averages of its albums, artists, and playlists.",
          ],
        },
      ],
    },
    {
      title: "Playlists",
      entries: [
        {
          label: "Import",
          summary: "Creates playlists from M3U and M3U8 files.",
          details: [
            "Each file becomes a playlist named after the file, holding the library's files at the paths it lists, in its order. Lines starting with # are skipped, relative paths start from the playlist file's folder, and file addresses are converted to paths. Web addresses are not files, so they count as tracks left out.",
            "A file that is valid UTF-8 is read as such, and any other is read as Latin-1. Every file is read before any playlist is made, so a file that cannot be read stops the import before any playlist is created, and the error names that file. The import reports how many playlists it created and how many listed tracks the library does not have.",
            "Only audio and video files already in the library are added, so import the music before its playlist.",
          ],
        },
        {
          label: "Create",
          summary: "Makes an empty playlist named Untitled Playlist and opens it.",
          details: ["A playlist's name cannot be blank. Tracks are added with Add to Playlist."],
        },
        {
          label: "Add to Playlist",
          summary: "Adds the selected files to an existing or new playlist.",
          details: [
            "Adding to an existing playlist appends the files at its end, and creating a playlist from it makes one with the name typed and the files in it.",
            "Only audio and video files are added, and files the playlist already has are skipped. The result reports how many tracks were added, or that the playlist already has the files or none of them are audio or video.",
          ],
        },
        {
          label: "Playlist Page",
          summary: "Edits a playlist's name and track order.",
          details: [
            "Move Selected Earlier and Move Selected Later move each selected track one place past an unselected neighbor, and selected tracks already at the start or end stay put. Remove Selected From Playlist asks first and keeps the files in the library.",
            "Changes are saved as you make them. A track change made from an outdated copy of the playlist is refused. When a track change fails, the playlist reloads, so the next edit starts from its latest tracks.",
          ],
        },
        {
          label: "Delete",
          summary: "Deletes playlists without touching their files.",
          details: ["Deleting asks for confirmation first and keeps the files in the library."],
        },
      ],
    },
    {
      title: "Player",
      entries: [
        {
          label: "Play",
          summary: "Plays tracks in order through the music player.",
          details: [
            "Playing a track queues every track the filters match, or every track of the album, artist, or playlist it was played from, in order, and starts from that track. Play on an artist, album, or playlist queues all of its tracks. When the compact player window is open, playback moves there and the main window's player stops.",
            "When a track ends, the next one plays. After the last one the player stops and empties the queue unless the whole queue loops. A track that cannot play is reported by name and skipped.",
          ],
        },
        {
          label: "Previous and Next",
          summary: "Moves through the queue.",
          details: [
            "Previous restarts the track when it is more than 3 seconds in, or when no track comes before it. Otherwise it plays the track before it in the order the queue is playing in. Next plays the track after it, and there is none after the last track unless the queue loops.",
            "With Shuffle on, both follow the shuffled order.",
          ],
        },
        {
          label: "Shuffle",
          summary: "Plays the rest of the queue in a random order.",
          details: [
            "Turning it on shuffles the queue's other tracks to play after the one playing, and turning it off goes on in the queue's own order from the track playing. The queue keeps its own order, and Shuffle changes only the order the tracks play in. Starting a new queue or resuming one reshuffles when Shuffle is on.",
          ],
        },
        {
          label: "Loop",
          summary: "Chooses whether the queue or the track repeats.",
          details: [
            "Loop steps through three modes, from Loop Off to Looping Queue to Looping Track, and then back to Loop Off. Looping Queue goes back to the first track after the last, and Looping Track repeats the track playing until the mode changes. Pop Out and Dock carry the shuffle and loop modes along.",
          ],
        },
        {
          label: "Mute",
          summary: "Silences the player and restores the volume when unmuted.",
          details: [
            "Muting remembers the volume before it, and unmuting returns to it. The volume and the volume before muting are saved when they change, and players start from the saved values.",
          ],
        },
        {
          label: "Volume",
          summary: "Sets the loudness of the music player.",
          details: [
            "The volume runs from silent to full and starts at full.",
            "Playing a queue from the main window in the open compact player keeps the compact player's volume, while Pop Out and Dock carry the volume along.",
          ],
        },
        {
          label: "Stop",
          summary: "Stops playback and empties the queue.",
          details: [],
        },
        {
          label: "Queue",
          summary: "The list of tracks waiting to play, in the order they were queued.",
          details: [
            "Shuffle changes the order the tracks play in, not the order of the queue. Playing a track from the queue moves playback to it. A queued track that has left the library cannot play, and playing it reports that it is no longer in the library.",
          ],
        },
      ],
    },
    {
      title: "Compact Player",
      entries: [
        {
          label: "Compact Player",
          summary: "A separate small window that keeps playing while you work elsewhere.",
          details: [
            "Only one compact window is open at a time, and a queue sent to it while it is open replaces its queue. The track playing can be rated from it.",
          ],
        },
        {
          label: "Pop Out",
          summary: "Moves the queue into the compact player window.",
          details: [
            "Pop Out sends the queue, the track playing, the time in the track, the shuffle and loop modes, and the volume to the compact window, and stops the main window's player. The compact window continues from the same time, playing if it was playing.",
            "Leaving the music view while a track plays or is loading does the same, so music keeps going in the compact window.",
          ],
        },
        {
          label: "Dock",
          summary: "Moves the queue back into the main window and closes the compact window.",
          details: [
            "Dock opens the music view in the main window and continues the queue from the same track and time, with the same shuffle, loop, and volume. The compact window then closes and its player stops.",
          ],
        },
        {
          label: "Cover Art Colors",
          summary: "Colors the music player from the playing track's cover art.",
          details: [
            "Cover Art Colors is on by default. Up to three dominant colors that differ enough from each other are taken from the cover. The accent is chosen among colors that are vivid enough and cover enough of the cover, favoring colors that are both vivid and widespread. A cover without such a color has no accent.",
            "A track without cover art, and a cover that cannot be read, keep the usual colors, and a failed read does not interrupt playback. Turning the setting off clears the colors.",
          ],
        },
      ],
    },
    {
      title: "External Player",
      entries: [
        {
          label: "Open in Player",
          summary: "Plays an album, artist, or playlist in another program.",
          details: [
            "Open in Player writes the tracks to a playlist file in the first file storage location, replacing the previous one, and opens it with Program. Each entry carries the track's length and a label of its artists and title, or its original file name when it has no music tags.",
            "Open Natively on audio files opens them with the same program. A program that cannot start is reported.",
          ],
        },
        {
          label: "Program",
          summary: "The program that opens music, or Windows' default program when blank.",
          details: [
            "Program is blank by default, which opens audio and playlists in Windows' default program. The program starts detached from Medior.",
          ],
        },
        {
          label: "Arguments",
          summary: "The command line given to the external player.",
          details: [
            "Arguments defaults to {path}, which stands for the file or playlist it opens. When the arguments leave it out, the path is added last. Several arguments are separated by spaces, and an argument with spaces goes in double quotes.",
          ],
        },
      ],
    },
    {
      title: "Settings and Hotkeys",
      entries: [
        {
          label: "Page Size",
          summary: "How many items each tab loads per page.",
          details: [
            "Tracks defaults to 96 and takes 10 to 500. Artists, Albums, and Playlists each default to 48 and take 10 to 250.",
          ],
        },
        {
          label: "Default Sort",
          summary: "The order each tab opens in.",
          details: [
            "Tracks default to Artist, ascending, and also sort by Title, Album, Year, and the file sorts. Artists and Albums default to Name, ascending. Playlists default to Date Modified, descending.",
            "Albums offer Artist, Date Created, Date Modified, Duration, Name, Rating, Size, Track Count, and Year. Artists offer Album Count, Date Created, Date Modified, Duration, Name, Rating, Size, and Track Count. Playlists offer the same choices as artists without Album Count.",
          ],
        },
        {
          label: "Hotkeys",
          summary: "The keys that rate and select tracks.",
          details: [
            "Rate 1 through Rate 9 default to the keys 1 through 9, and Select All in View defaults to Ctrl+A. They work on the music view and on the tracks of album, artist, and playlist pages.",
            "A rating key rates the one selected track and does nothing when none or several are selected. Albums, artists, and playlists take no rating keys, since their ratings are the averages of their tracks. Select All in View works on every tab.",
          ],
        },
      ],
    },
  ],
};
