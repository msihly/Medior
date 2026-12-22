import { useState } from "react";
import { Button, Chip, Comp, LoadingOverlay, Modal, Text, View } from "medior/components";
import { useStores } from "medior/store";
import { colors, toast } from "medior/utils/client";
import { Fmt } from "medior/utils/common";
import { DictionarySectionRow } from "./tag-dictionary-modal/dictionary-section-row";

export const TagDictionaryModal = Comp(() => {
  const stores = useStores();
  const store = stores.tag.dictionary;

  const [isImporting, setIsImporting] = useState(false);

  const handleClose = () => {
    if (!isImporting) store.close();
  };

  const handleImport = async () => {
    setIsImporting(true);

    const res = await store.importDictionary();

    if (!res.success) {
      toast.error(res.error);
      setIsImporting(false);
    }
  };

  const handleKeepAllMine = async () => {
    const res = await store.setAllChoices("mine");
    if (!res.success) toast.error(res.error);
  };

  const handleUseAllDictionary = async () => {
    const res = await store.setAllChoices("dictionary");
    if (!res.success) toast.error(res.error);
  };

  return (
    <Modal.Container isLoading={isImporting} onClose={handleClose} height="80%" width="60rem">
      <LoadingOverlay isLoading={store.isLoading} />

      <Modal.Header>
        <Text preset="title">{"Import Tag Dictionary"}</Text>
      </Modal.Header>

      <Modal.Content>
        {store.preview && (
          <View row align="center" justify="space-between" spacing="0.5rem">
            <View row align="center" spacing="0.5rem">
              <Chip label={`${Fmt.commas(store.preview.newTagCount)} New Tags`} width="10rem" />

              <Chip
                label={`${Fmt.commas(store.preview.newCategoryLabels.length)} New Categories`}
                width="10rem"
              />

              <Chip label={`${Fmt.commas(store.preview.differCount)} Tags Differ`} width="10rem" />
            </View>

            {store.preview.items.length > 0 && (
              <View row align="center" spacing="0.5rem">
                <Button
                  text="Keep All Mine"
                  onClick={handleKeepAllMine}
                  colorOnHover={colors.control}
                />

                <Button
                  text="Use All Dictionary"
                  onClick={handleUseAllDictionary}
                  colorOnHover={colors.control}
                />
              </View>
            )}
          </View>
        )}

        {store.preview?.sections.map((section) => (
          <DictionarySectionRow key={section.label} section={section} />
        ))}
      </Modal.Content>

      <Modal.Footer>
        <Button text="Cancel" icon="Close" onClick={handleClose} colorOnHover={colors.custom.red} />

        <Button
          text="Import"
          icon="Check"
          onClick={handleImport}
          disabled={!store.preview || store.isLoading || !store.sectionLabels.length}
          color={colors.custom.blue}
        />
      </Modal.Footer>
    </Modal.Container>
  );
});
