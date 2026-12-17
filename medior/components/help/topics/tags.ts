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
            "The tag editor sets a tag's label, aliases, parents, children, category, and fields.",
          details: [
            "Labels must be unique regardless of case and surrounding spaces. Choosing an existing tag's label loads that tag instead.",
          ],
          shot: "tags-creating-and-editing-tags",
        },
        {
          label: "Parents and Children",
          summary: "A file with a tag counts toward every ancestor of that tag.",
          details: [
            "Saving is refused when the parents, children, or tag fields would make a tag its own ancestor.",
            "Edit Tag Relations adds or removes the same parents and children on every selected tag, and refuses the whole change if a selected tag no longer exists or a tag would become its own ancestor.",
          ],
          shot: "tags-parents-and-children",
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
            "With Inheritable on, a tag's descendants take the color, icon, and sort rank they lack, along with the fields and date label it defines.",
          details: [
            "Inheritance follows only parent tags, not tags held in tag fields, and passes through ancestors that aren't inheritable.",
            "Turning Inheritable off removes the saved values of the fields descendants no longer inherit.",
          ],
        },
        {
          label: "Fields",
          summary:
            "Date, Number, Tags, and Text fields that an inheritable tag defines are filled in on its descendants, never on the tag itself.",
          details: [
            "Removing a saved field removes its values from every tag after a confirmation. A tag that stops inheriting a field loses its value when it saves.",
            "A Tags field picks from the tags below its source tag, or from every tag when it has none. A tag held in one counts as a parent of the tag holding it in searches and file counts.",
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
            "It runs as a background job, and tags rebuilt before a stop keep their new expression.",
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
            "The Missing Field filter finds tags that inherit a chosen field but hold no value for it.",
          ],
          shot: "tags-tag-manager",
        },
        {
          label: "Descendants Modes",
          summary:
            "Include (Descendants) and Exclude (Descendants) reach every tag below the chosen one, through parent tags and tag fields.",
          details: [
            "In the Tag Manager, Include (Descendants) with several tags keeps only tags below every one of them.",
            "Include (Required) isn't offered for tags, and a saved search that used it searches as Include (Optional).",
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
            "The kept tag keeps its own field values and manual rating, and takes the merged tag's where it has none.",
          ],
        },
        {
          label: "Delete",
          summary:
            "Removes tags from every file, collection, import, media program, cast member, music artist, and other tag that held them, without deleting any file.",
          details: [
            "Values of fields the tag defined are removed from every tag, and tag fields that drew their options from it accept any tag afterward.",
            "Deleting selected tags runs as a background job, and only one delete or Regenerate RegEx job runs at a time.",
            "A tag that fails doesn't stop the others, and stopping keeps the deletions already made.",
          ],
        },
      ],
    },
  ],
};
