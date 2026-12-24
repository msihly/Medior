import { useState } from "react";
import {
  BookAttachModal,
  Button,
  Comp,
  MEDIA_PROGRAM_BUTTON_PROPS,
  MediaProgramSection,
  SearchLoadingOverlay,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { sortBookFiles } from "medior/utils/common";
import { BookFileRow } from "./book-file-row";

export const BookFiles = Comp(() => {
  const stores = useStores();
  const store = stores.book.editor;

  const [isAttachOpen, setIsAttachOpen] = useState(false);

  const files = sortBookFiles(
    store.book.fileIds.map((id) => store.files.getResult(id)).filter(Boolean),
  );

  return (
    <MediaProgramSection
      title="Files"
      actions={
        <Button
          {...MEDIA_PROGRAM_BUTTON_PROPS}
          text="Attach"
          icon="AttachFile"
          onClick={() => setIsAttachOpen(true)}
        />
      }
    >
      <View column position="relative" minHeight="2.5rem" spacing="0.2rem">
        <SearchLoadingOverlay store={store.files} />

        {files.map((file) => (
          <BookFileRow key={file.id} file={file} />
        ))}
      </View>

      {isAttachOpen && <BookAttachModal setVisible={setIsAttachOpen} />}
    </MediaProgramSection>
  );
});
