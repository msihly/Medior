import {
  Button,
  Comp,
  MEDIA_PROGRAM_BUTTON_PROPS,
  MediaProgramAboutRows,
  MediaProgramDescription,
  MediaProgramInlineInput,
  MediaProgramPillGroup,
  MediaProgramRating,
  TagChip,
  Text,
  View,
} from "medior/components";
import { formatDate } from "medior/components/drawer/activity-meta";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { Fmt } from "medior/utils/common";

export interface CollectionEditorAboutProps {
  mode: "edit" | "merge";
  onRating?: (rating: number) => Promise<void>;
}

/**
 * The collection's title, rating, and description, edited where they're shown, with its saved file count, size, dates, and tags, in the column beside its files.
 * The title and description are saved with the collection, while the rating saves at once. A merge's preview keeps its rating for Merge to save, and leaves out the size and modified date, which are the first collection's until the merge saves.
 */
export const CollectionEditorAbout = Comp(({ mode, onRating }: CollectionEditorAboutProps) => {
  const stores = useStores();
  const store = stores.collection.editor;

  const collection = store.collection;
  const isMerge = mode === "merge";
  const rows = collection
    ? [
        { label: "Files", value: Fmt.commas(collection.fileCount) },
        { label: "Size", value: isMerge ? null : Fmt.bytes(collection.size ?? 0) },
        { label: "Created", value: formatDate(collection.dateCreated) },
        {
          label: "Modified",
          value: !isMerge && collection.dateModified ? formatDate(collection.dateModified) : null,
        },
      ].filter(({ value }) => value)
    : [];

  const handleDescription = (description: string) => {
    store.setHasUnsavedChanges(true);
    store.setDescription(description);
  };

  const handleRating = async (rating: number) => {
    if (isMerge) collection.update({ rating, ratingIsManual: rating > 0 });
    else if (onRating) await onRating(rating);
    else {
      const res = await stores.collection.updateCollRating({ id: collection.id, rating });
      if (!res.success) toast.error(res.error);
    }
  };

  const handleTitle = (title: string) => {
    store.setHasUnsavedChanges(true);
    store.setTitle(title);
  };

  return (
    <View column flex="none" width="16rem" spacing="0.75rem" overflow="hidden auto">
      {collection && (
        <>
          <View column align="flex-start" spacing="0.25rem">
            <MediaProgramInlineInput
              value={store.title}
              onSave={handleTitle}
              fontSize="1.5em"
              fontWeight={700}
              height="auto"
              width="100%"
            >
              <Text
                color={store.title ? undefined : colors.custom.lightGrey}
                fontSize="1.5em"
                fontWeight={700}
                whiteSpace="normal"
                lineHeight={1.15}
              >
                {store.title || "Add Title"}
              </Text>
            </MediaProgramInlineInput>

            <MediaProgramRating rating={collection.rating} setRating={handleRating} />
          </View>

          <MediaProgramAboutRows rows={rows} />

          {store.tags.length > 0 && (
            <MediaProgramPillGroup label="Tags">
              {store.tags.map((tag) => (
                <TagChip key={tag.id} tag={tag} hasEditor />
              ))}
            </MediaProgramPillGroup>
          )}

          <View column align="flex-start">
            <MediaProgramInlineInput
              value={store.description}
              onSave={handleDescription}
              width="100%"
              multiline
            >
              {store.description.trim() ? (
                <MediaProgramDescription text={store.description} />
              ) : (
                <Button
                  {...MEDIA_PROGRAM_BUTTON_PROPS}
                  text="Add Description"
                  icon="Notes"
                  textColor={colors.custom.lightGrey}
                />
              )}
            </MediaProgramInlineInput>
          </View>
        </>
      )}
    </View>
  );
});
