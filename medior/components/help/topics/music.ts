import type { HelpTopic } from "./types";

export const MUSIC_TOPIC: HelpTopic = {
  icon: "LibraryMusic",
  label: "Music",
  sections: [
    {
      title: "Importing Music",
      entries: [
        {
          label: "Tracks",
          summary:
            "An audio file becomes a track when its import or refresh reads an artist or an album from its tags or name.",
          details: [
            "A file that gives neither stays an ordinary file outside the music library.",
            "A file imported with Music off has no music read, refreshes included. Files keep the music options they were imported with, so a refresh reads their music the same way again.",
          ],
          shot: "music-tracks",
        },
        {
          label: "Parse Name",
          summary: "Fills a missing artist or title from the file name, using the Name Pattern.",
          details: [
            "A name that doesn't match the pattern gives nothing. A changed pattern applies to new imports and to files refreshed afterward.",
          ],
        },
        {
          label: "Splitting Artist Credits",
          summary: "A credit naming several artists lists the track under each of them.",
          details: [
            "Names on Artists Kept Whole, like Above & Beyond, are never split. The list applies to files imported or refreshed afterward.",
            "Artists after ft., feat., or featuring are listed only with List Featured Artists on.",
          ],
        },
        {
          label: "Ignore Album Tags",
          summary: "Leaves album, album artist, disc, and track tags out of the import.",
          details: [
            "With it on, every track is a loose track under its artists, so those artists have no albums.",
          ],
        },
      ],
    },
    {
      title: "Albums and Artists",
      entries: [
        {
          label: "Albums",
          summary:
            "An album is the tracks with the same album name under the same first artist, so two artists' albums with one name stay apart.",
          details: ["The first artist is the first album artist when the tags give one."],
        },
        {
          label: "Artists",
          summary: "An artist exists while at least one track credits it.",
          details: ["A track with an album but no artist goes under Unknown Artist."],
        },
        {
          label: "Ratings",
          summary: "Album, artist, and playlist ratings are the averages of their rated tracks.",
          details: [
            "Import and refresh take the rating a player saved in a file's ID3v2.3 or ID3v2.4 tag when Medior has no rating for it, and a rating already in Medior is kept.",
          ],
        },
        {
          label: "Artist Category",
          summary: "Set a category to give every artist a tag that all of its tracks carry.",
          details: [
            "Saving a new category starts a background job that links every artist and tags all of its tracks.",
            "Only imports, refreshes, and that job add artist tags, so a tag you remove from a track stays removed until one of them runs for it again.",
          ],
        },
      ],
    },
    {
      title: "Playing",
      entries: [
        {
          label: "Play",
          summary:
            "Playing a track queues every track the filters match, or every track of the album, artist, or playlist it came from, and starts from that track.",
          details: ["A track that can't play is reported by name and skipped."],
        },
        {
          label: "Playing Tracks",
          summary:
            "Lists the queue in play order with the playing track's details and cover art while a track is loaded.",
          details: [],
        },
        {
          label: "Compact Player",
          summary: "A separate small window that keeps playing while you work elsewhere.",
          details: [
            "Pop Out moves the queue, the time in the track, shuffle, loop, and volume there. Leaving the music view while a track plays does the same.",
          ],
          shot: "music-compact-player",
        },
        {
          label: "Open in Player",
          summary:
            "Plays an album, artist, or playlist in another program through a playlist file.",
          details: [
            "The playlist file is written to the first file storage location, replacing the previous one.",
            "A blank Program uses Windows' default program. Open Natively on audio files uses the same program.",
          ],
        },
      ],
    },
    {
      title: "Playlists",
      entries: [
        {
          label: "Import Playlists",
          summary:
            "Creates a playlist from each M3U, M3U8, or MusicBee playlist file, named after the file.",
          details: [
            "Only audio and video files already in the library are added, so import the music before its playlist. The import reports how many listed tracks are missing.",
            "A file that can't be read stops the import before any playlist is created.",
          ],
        },
        {
          label: "Editing Playlists",
          summary:
            "Reorder and remove tracks on the playlist page, and changes save as you make them.",
          details: [
            "Add to Playlist appends the selected audio and video files to an existing or new playlist, skipping files it already holds.",
            "Removing tracks or deleting a playlist keeps the files in the library.",
            "Deleting a file from the library drops it from every playlist, and a file merged as a duplicate is replaced by the file it merged into.",
          ],
          shot: "music-playlist-editor",
        },
      ],
    },
  ],
};
