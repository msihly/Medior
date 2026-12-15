import type { HelpTopic } from "./types";

export const TAGS_TOPIC: HelpTopic = {
  icon: "Label",
  label: "Tags",
  sections: [
    {
      title: "Tag Manager",
      entries: [
        {
          label: "Tag Manager",
          summary: "Searches, selects, and acts on tags in bulk.",
          details: [
            "Deleting tags and regenerating regular expressions run as background jobs, one at a time. While one runs, the Tag Manager starts no other.",
          ],
        },
        {
          label: "Tag Card",
          summary:
            "One tag in the Tag Manager, with its file count, total size, rating, thumbnail, color, and icon.",
          details: [
            "A tag's thumbnail comes from the oldest file it counts. Its color and icon are its own or inherited from an inheritable ancestor.",
            "Find Similar opens the Tag Manager on the tags found on the files that have this tag. Refresh works on the tag as described under Refresh Selected Tags.",
          ],
        },
        {
          label: "Create",
          summary: "Creates a new tag in the tag editor.",
          details: [
            "Tag boxes that allow creating also create a tag when a label that doesn't exist is entered.",
          ],
        },
        {
          label: "Delete Selected Tags",
          summary: "Deletes the selected tags after a confirmation, without deleting any file.",
          details: [
            "Tags are deleted one at a time. A tag that fails is counted as a failure without stopping the others. Stopping the job keeps the deletions already made, and the result reports how many tags were deleted.",
            "Deleting a tag removes it from every file, collection, import, media program, cast member, and music artist that held it, and from the parents, children, and tag fields of other tags. Values of the fields the tag defined are removed from every tag, and tag fields that drew their options from it accept any tag afterward. Descendants drop the values of fields they no longer inherit.",
          ],
        },
        {
          label: "Search Selected Tags in a New Tab",
          summary: "Opens a new Files search tab that searches for the selected tags.",
          details: [
            "Each tag is searched in the Include (Descendants) mode, so the results are files that have every selected tag or a tag below it. The same search is available for a single tag.",
          ],
        },
        {
          label: "Edit Tag Relations",
          summary: "Adds or removes the same parents and children on every selected tag at once.",
          details: [
            "A tag can't be both a parent and a child to add, and adding a tag cancels its removal. The whole change is refused when a selected tag no longer exists or when the change would make a tag its own ancestor. Closing with pending changes asks to discard them first.",
          ],
        },
        {
          label: "Refresh Selected Tags",
          summary: "Queues a refresh of every selected tag as a background operation in Activity.",
          details: [
            "Tags deleted before their turn are skipped. Refreshing a tag rebuilds the ancestry of the tag and of every tag above and below it, and recounts the tag's file count, size, rating, and thumbnail from its files.",
          ],
        },
        {
          label: "Selection Buttons",
          summary: "Deselect All Tags, Select All Tags in View, and Select All Tags in Query.",
          details: [
            "Select All Tags in View selects the tags on the current page. Select All Tags in Query selects every tag the search matches.",
          ],
        },
      ],
    },
    {
      title: "Tag Search",
      entries: [
        {
          label: "Filter",
          summary: "Narrows the Tag Manager's tags with the filters below and sorts them.",
          details: [
            "Each of Label, Alias, File Count, Rating, Parent Tag Count, Child Tag Count, Date Created, Date Modified, and Date of Inception is Required or Optional, and each starts as Required. Every Required filter must match, and when any filters are Optional, at least one of them must match.",
          ],
        },
        {
          label: "Tags",
          summary:
            "Filters tags by other tags, with the include and exclude modes of the file search except Include (Required).",
          details: [
            "The plain modes match the tags themselves. Include (Optional) keeps tags that are one of the optional tags, and Exclude removes the chosen tags. A tag can only be itself, so Include (Required) is not offered, and a tag left in that mode by a saved search is shown and searched as Include (Optional).",
            "Include (Descendants) keeps a chosen tag and the tags below it, and with several chosen tags, only tags below every one of them. Exclude (Descendants) removes a chosen tag and every tag below it. A tag counts as below another through its parents and through the tags held in its tag fields.",
          ],
        },
        {
          label: "On Files with Tag",
          summary: "Shows the other tags found on the files that have one chosen tag.",
          details: [
            "Only tags placed on those files directly count, not their ancestors. The chosen tag itself is left out. Find Similar fills this filter in after clearing the other filters.",
          ],
        },
        {
          label: "Missing Field",
          summary: "Shows tags that inherit a chosen field but hold no value for it.",
          details: [
            "Only fields of inheritable tags can be chosen. The results are the tags below the defining tag through Parent Tags that have no value for the field. A text, number, or date field is missing when it is blank, and a tag field is missing when it holds no tags. With no field chosen, the filter does nothing.",
          ],
        },
        {
          label: "Has RegEx",
          summary: "Keeps only tags with a regular expression, only tags without one, or either.",
          details: [],
        },
        {
          label: "Label",
          summary: "Matches a tag's label against a regular expression that ignores case.",
          details: [
            "Alias matches any of the tag's aliases the same way. Spaces outside brackets and parentheses split the text into terms, and every term must match.",
          ],
        },
        {
          label: "File Count",
          summary: "Compares how many files a tag counts, including files of the tags below it.",
          details: [
            "Rating compares the tag's rating from 0 to 9. Parent Tag Count and Child Tag Count compare how many direct parents or children the tag has, from 0.",
          ],
        },
        {
          label: "Date of Inception",
          summary:
            "Limits tags by their Date of Inception between a start and an end date, or to the last number of days.",
          details: [
            "Date Created and Date Modified work the same way, and their end date includes the whole end day. A last days value replaces the start date.",
          ],
        },
        {
          label: "Tag Sorting",
          summary: "Sorts tags by count, dates, label, rating, or size.",
          details: [
            "The sorts are Count, Date Created, Date Modified, Date of Inception, Label, Rating, and Size, each ascending or descending.",
          ],
        },
      ],
    },
    {
      title: "Tag Editor",
      entries: [
        {
          label: "Tag Editor",
          summary: "Creates or edits one tag.",
          details: [
            "Saving is refused when the label is blank or already belongs to another tag. Saving also fails when the parents, children, or tag fields would make a tag its own ancestor.",
            "Saving relationship changes updates the other side of each relationship and queues the affected tags' ancestry and file counts to be rebuilt in the background. A second editor can be opened from inside the first on a related tag.",
          ],
        },
        {
          label: "Label",
          summary:
            "The tag's name, which must be unique regardless of case and surrounding spaces.",
          details: [
            "A label that already belongs to another tag can't be saved, and that tag can be edited instead. Choosing an existing tag's label loads that tag into the editor. Labels are saved without surrounding spaces.",
            "Renaming a tag moves its regular expression match mode from the old label to the new one.",
          ],
        },
        {
          label: "Aliases",
          summary: "Other names for the tag.",
          details: [
            "Aliases are saved without surrounding spaces, without blanks, without repeats, and without one equal to the label, all compared regardless of case. The label and the aliases are the terms that regular expressions are built from and that other tags' expressions are checked against.",
          ],
        },
        {
          label: "Parent Tags",
          summary: "The tags this tag sits under, so that it counts under them.",
          details: [
            "A tag can't be its own parent, and a tag can't be both its parent and its child. A parent can be created while picking it.",
            "A file with this tag counts toward every ancestor of the tag, and searches in a Descendants mode for an ancestor find it. A tag also inherits the category color, icon, sort rank, and fields of its inheritable ancestors.",
          ],
        },
        {
          label: "Child Tags",
          summary: "The tags that sit under this tag.",
          details: [
            "Children follow the same rules as parents. Adding or removing a child changes that child's parents when the tag saves. A child that loses this tag as a parent drops the values of fields it no longer inherits.",
          ],
        },
        {
          label: "Ancestry",
          summary: "The tag's ancestors and children, including unsaved changes.",
          details: [
            "It follows the parents and children chosen in the editor before saving, and it updates when a related tag is renamed, re-parented, or deleted.",
          ],
        },
        {
          label: "Create Options",
          summary: "Keeps the editor open after saving to create several tags in a row.",
          details: [
            "They apply only when creating. Continue clears the label, aliases, regular expression, category, fields, and date after each save. Parent and Child keep the chosen parents or children for the next tag, and they work only while Continue is on.",
          ],
        },
        {
          label: "Merge",
          summary: "Merges another tag into this one and deletes the other tag.",
          details: [
            "The tag with more files is kept, and on a tie the tag being edited is kept. Either label can be kept, and the other becomes an alias. The aliases of both tags are joined, and the kept tag's regular expression is used.",
            "The parents and children of both tags are combined, minus the two tags themselves. The kept tag keeps its own field values and takes the merged tag's values for fields it has no value for. The kept tag's manual rating wins, then the merged tag's.",
            "Every file, collection, import, media program, cast member, music artist, and tag field that held the merged tag gets the kept tag instead. The merged tag is then deleted, and the kept tag reopens in the editor.",
          ],
        },
        {
          label: "Delete Tag",
          summary: "Deletes the tag after a confirmation, without deleting any file.",
          details: [
            "The tag is removed from everything that held it, as described under Delete Selected Tags.",
          ],
        },
      ],
    },
    {
      title: "Regular Expressions",
      entries: [
        {
          label: "Regular Expression",
          summary: "A pattern that lets imports match a tag automatically.",
          details: [
            "Expressions match regardless of case and line by line, so an Exact term can match any one line of the text. Imports with the matching options on test folder-derived tag labels, file names, and ComfyUI positive prompts against every tag's expression and add the tags that match.",
            "The expression is built from the label and alias terms with a match mode each, followed by the custom pattern. Spaces, dashes, and underscores in a term match any run of spaces, dashes, underscores, and dots.",
          ],
        },
        {
          label: "All Terms",
          summary: "Sets the match mode of every term at once.",
          details: [
            "Each term is Off, Exact, Whole Word, or Partial, and a new alias starts as Off. Off leaves the term out. Exact matches a whole line. Whole Word matches the term when no letter or digit touches either end of it. Partial matches the term anywhere.",
          ],
        },
        {
          label: "Custom Pattern",
          summary:
            "Extra regular expression text that is added as one more alternative after the terms.",
          details: [
            "When a saved expression is loaded, any part that isn't a term of the current label or aliases is kept in the custom pattern.",
          ],
        },
        {
          label: "Test String",
          summary: "Checks whether the whole expression matches sample text.",
          details: ["The text can hold several lines."],
        },
        {
          label: "Matches the labels or aliases of",
          summary: "Lists other tags whose labels or aliases the draft expression matches.",
          details: [
            "A second list, Label or aliases matched by the RegEx of, names other tags whose expressions match this tag's label or aliases. Each list holds up to 1000 tags and reports the full count. The check runs only while the label has text and the expression is valid.",
          ],
        },
        {
          label: "Regenerate RegEx",
          summary: "Rebuilds the selected tags' expressions from their labels and aliases.",
          details: [
            "Each expression becomes an Exact term for the label and for each alias, which replaces any custom pattern and other modes. Tags are rebuilt one at a time. A tag that fails is counted as a failure without stopping the others, and tags rebuilt before a stop keep their new expression.",
            "New tags that imports create with New Tags to RegEx on get the same kind of expression.",
          ],
        },
        {
          label: "Find Overlapping RegEx",
          summary:
            "Lists pairs of tags where one tag's expression matches another tag's label or alias.",
          details: [
            "Each pair appears once with the term that matched, sorted by the label of the tag with the expression and then by the other label. Up to the first 1000 pairs are listed with the total count. Merge starts a merge of the two tags, and the list is checked again after the merge closes.",
          ],
        },
      ],
    },
    {
      title: "Categories and Fields",
      entries: [
        {
          label: "Sort Rank",
          summary:
            "A number that decides which ancestor's category settings and fields win and which tags are listed first.",
          details: [
            "A tag without its own color, icon, or sort rank takes them from its nearest inheritable ancestors through Parent Tags. At each level, parents with a higher sort rank are read first, then those with a lower ID. A tag's own values always come first.",
            "Where Medior lists a set of tags together, tags with a higher sort rank come first, then tags grouped by color and by icon, then tags with more files.",
          ],
        },
        {
          label: "Color",
          summary: "The color that marks the tag, which descendants can inherit.",
          details: ["A tag with no color of its own takes an inheritable ancestor's."],
        },
        {
          label: "Icon",
          summary: "The icon that marks the tag, which descendants can inherit.",
          details: ["A tag can have no icon. Icons are inherited like colors."],
        },
        {
          label: "Inheritable",
          summary:
            "Lets this tag's descendants inherit its color, icon, sort rank, fields, and date label.",
          details: [
            "With it on, descendants through Parent Tags take the color, icon, and sort rank they lack, and they inherit the fields the tag defines. A tag's own fields apply to its descendants and never to the tag itself. Inheritance follows only Parent Tags, not the tags held in tag fields, and it passes through ancestors that aren't inheritable.",
            "Turning it off removes the saved values of the fields that descendants no longer inherit.",
          ],
        },
        {
          label: "Fields",
          summary: "Holds the tag's Date of Inception and its values for the fields it inherits.",
          details: [
            "Inherited fields are ordered nearest definer first. Blank values aren't saved. Values are saved with the tag, and values of fields the tag stops inheriting are removed when it saves.",
          ],
        },
        {
          label: "Edit Fields",
          summary:
            "Adds, renames, reorders, and removes the fields this tag's descendants inherit.",
          details: [
            "Date Label renames Date of Inception for descendants. Blank field labels are refused. The changes apply when the tag saves.",
            "A saved field keeps its kind and source tag. Removing a saved field removes its values from every tag when the tag saves, after a confirmation.",
          ],
        },
        {
          label: "Field Kinds",
          summary: "A field is a Date, a Number, Tags, or Text.",
          details: [
            "Date fields hold a date, Number fields a number, and Text fields text. Tags fields hold tags, picked from the tags below the field's source tag through Parent Tags, or from every tag when no source tag is set. A tag created from a tags field gets the source tag as its parent.",
            "A tag held in a tags field counts as a parent of the tag in searches and file counts, so the Descendants modes find the tag under it.",
          ],
        },
        {
          label: "Date of Inception",
          summary:
            "A date stored on a tag, which the nearest inheritable ancestor with a date label can rename.",
          details: ["The Tag Manager can filter and sort by it."],
        },
      ],
    },
    {
      title: "Ratings and Settings",
      entries: [
        {
          label: "Tag Rating",
          summary:
            "A tag's rating is the average rating of the files it counts unless it was set by hand.",
          details: [
            "Only files with a rating count toward the average. A tag with no rated files has a rating of 0. The files of tags below a tag count toward its average.",
            "Setting a rating from 1 to 9 makes it manual and fixes it. Setting 0 clears the manual rating, and the tag shows 0 until its counts next change or it is refreshed, when the average applies again.",
          ],
        },
        {
          label: "Counts and Sizes",
          summary: "Each tag keeps the number and total size of the files it counts.",
          details: [
            "A tag counts the files that have it or any tag below it. The counts follow files as their tags, sizes, and ratings change, and they are kept up to date in the background.",
            "Refresh recounts a tag from its files.",
          ],
        },
        {
          label: "Page Size",
          summary: "How many tags the Tag Manager lists on a page.",
          details: ["It accepts 1 to 200 and defaults to 48."],
        },
        {
          label: "Default Sort",
          summary: "The sort the Tag Manager starts with.",
          details: ["It defaults to Date Created, newest first."],
        },
        {
          label: "Tag Hotkeys",
          summary: "Rate the selected tag and select every tag in view.",
          details: [
            "Rate 1 to Rate 9 rate the selected tag only when exactly one tag is selected. Select All in View selects every tag on the current page. The defaults are the keys 1 to 9 and Ctrl+A.",
          ],
        },
      ],
    },
  ],
};
