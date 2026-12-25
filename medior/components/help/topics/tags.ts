import type { HelpTopic } from "./types";

export const TAGS_TOPIC: HelpTopic = {
  icon: "Label",
  label: "Tags",
  sections: [
    {
      title: "Organizing Tags into a Hierarchy",
      entries: [
        {
          label: "Creating and Editing Tags",
          summary:
            "The tag editor sets a tag's label, aliases, parents, children, style, date of inception, and category entries.",
          details: [
            "Labels must be unique regardless of case and surrounding spaces. Choosing an existing tag's label loads that tag instead.",
          ],
          shot: "tag-editor",
        },
        {
          label: "Parents and Children",
          summary: "A file with a tag counts toward every ancestor of that tag.",
          details: [
            "Saving is refused when the parents or children would make a tag its own ancestor.",
            "Edit Tag Relations adds or removes the same parents and children on every selected tag, and refuses the whole change if a selected tag no longer exists or a tag would become its own ancestor.",
          ],
        },
        {
          label: "Counts and Ratings",
          summary:
            "A tag keeps the number and total size of the files that have it or any tag below it, kept up to date in the background.",
          details: [
            "Its rating is the average of those files that have a rating, or 0 when none do. Setting a rating from 1 to 9 fixes it by hand.",
            "Setting 0 clears it, and the tag shows 0 until its counts next change or it is refreshed.",
            "Refresh Selected Tags recounts tags from their files and rebuilds their ancestry as a background operation in Activity.",
          ],
        },
        {
          label: "Inheritance",
          summary:
            "With Inheritable on, a tag's descendants take the color, icon, and sort rank they lack.",
          details: [
            "Inheritance follows only parent tags and passes through ancestors that aren't inheritable.",
          ],
        },
        {
          label: "Tag Categories",
          summary:
            "A category lists option tags outside the tag hierarchy, and any tag can hold an entry of one or more options, None, or nothing.",
          details: [
            "Convert to Category turns a tag's children into a category's options, deleting the tag if nothing else uses it.",
            "Tags in an entry that aren't options yet become options when the tag is saved.",
            "Removing an option or deleting a category removes it from every tag's entries, and deleting a category also clears the Media Programs cast settings that use it.",
          ],
        },
      ],
    },
    {
      title: "Importing the Tag Dictionary",
      entries: [
        {
          label: "Import Tag Dictionary",
          summary:
            "Adds the checked sections of Medior's built-in tags and categories to the library after a review of every way they differ from your tags.",
          details: [
            "A dictionary tag matches your tag with the same label. When its label is one of your tags' aliases, or one of its aliases is your tag's label, you choose between using your tag and creating the dictionary's. Keeping your tag's label adds the dictionary's label as an alias, and taking the dictionary's keeps yours as one.",
            "Aliases, parents, and options the dictionary adds start on Add. Options lists only categories the checked sections import. Other differences start on Use Dictionary when your tag has no value there, and on Keep Mine when they would replace a value you set. Parents that would make a tag its own ancestor are skipped.",
            "Sections with tags missing from your library start checked, and a section also adds the parents and options it links to in other sections. Import is refused when your tags changed after the review, and tags that fail don't stop the others.",
          ],
          shot: "import-tag-dictionary",
        },
        {
          label: "Dictionary Contents",
          summary: "People and color categories, plus a hierarchy of everyday subjects.",
          details: [
            "Each nationality tag carries its flag and the flag's main color, inherited by tags below it, and is also the Ethnicity and Language option of the same name. The seven OMB 2024 groups are parents of the nationalities of their regions.",
            "Ages 1yo to 100yo sit under the MeSH life stages, each labeled by stage with its year range as an alias.",
            "Part colors such as White Hair hold a Color entry, so a Color: Has White category filter finds every white part while each part stays searchable alone.",
          ],
        },
      ],
    },
    {
      title: "Matching Tags Automatically",
      entries: [
        {
          label: "Regular Expressions",
          summary:
            "Imports with the matching options on add every tag whose expression matches a folder-derived tag label, file name, or ComfyUI positive prompt.",
          details: [
            "An expression is built from the label and aliases, each Off, Exact, Whole Word, or Partial, plus an optional custom pattern. New aliases start as Off.",
            "Exact matches a whole line, Whole Word matches when no letter or digit touches either end, and Partial matches anywhere.",
            "Find Overlapping RegEx lists pairs where one tag's expression matches another tag's label or alias, so you can merge them.",
          ],
        },
        {
          label: "Regenerate RegEx",
          summary:
            "Replaces the selected tags' expressions with an Exact term for each label and alias, dropping any custom pattern and other modes.",
          details: [
            "It runs as a background job, and tags rebuilt before a stop keep their new expression. Regenerating more tags while it runs adds them to that job, and it's refused while a tag deletion or dictionary import runs.",
            "New tags that imports create with New Tags to RegEx on get the same kind of expression.",
          ],
        },
      ],
    },
    {
      title: "Searching with Tags",
      entries: [
        {
          label: "Tag Manager",
          summary: "Searches tags and acts on a selection of them in bulk.",
          details: [
            "Select All Tags in Query selects every tag the search matches, not just the current page.",
            "In Category finds a category's options, and In No Category finds tags that are no category's option.",
            "Edit Tag Relations also sets, adds, removes, or clears category entries on every selected tag.",
          ],
          shot: "tag-manager",
        },
        {
          label: "Descendants Modes",
          summary:
            "Include (Descendants) and Exclude (Descendants) reach every tag below the chosen one through parent tags.",
          details: [
            "In the Tag Manager, Include (Descendants) with several tags keeps only tags below every one of them.",
            "Include (Required) isn't offered for tags, and a saved search that used it searches as Include (Optional).",
          ],
        },
        {
          label: "Category Filters",
          summary:
            "Category filters match items by a tag's entry for a category: Has, Missing, or None. Has with chosen options matches only entries holding one of them.",
          details: [
            "Files, collections, imports, music tracks, and media programs match when one of their tags, or a tag above one, holds the entry, and Missing when none does.",
            "Every row must match, and Has counts None entries. Media Programs pick whether a row checks Cast, Genres, or Tags.",
          ],
        },
      ],
    },
    {
      title: "Merging and Deleting",
      entries: [
        {
          label: "Merge",
          summary:
            "Moves everything that held another tag to this one, then deletes the other tag.",
          details: [
            "The tag with more files is kept, or the one you're editing on a tie. You choose which label stays, and the other becomes an alias.",
            "Aliases, parents, and children are combined, and the kept tag's expression is used.",
            "Category entries combine both tags' options and stay None only when neither tag has any. The kept tag keeps its manual rating, or takes the merged tag's when it has none.",
          ],
        },
        {
          label: "Delete",
          summary:
            "Removes tags from every file, saved face, collection, import, media program, cast member, music artist, book author, and other tag that held them, without deleting any file.",
          details: [
            "The tag is also removed from every category's options and every tag's entries.",
            "Deleting selected tags runs as a background job. Deleting more tags while it runs adds them to that job, and Delete is refused while Regenerate RegEx or a dictionary import runs.",
            "A tag that fails doesn't stop the others, and stopping keeps the deletions already made.",
          ],
        },
      ],
    },
  ],
};
