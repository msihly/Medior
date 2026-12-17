import { Comp, View } from "medior/components";
import { File, useStores } from "medior/store";
import { getNameTranslation } from "medior/utils/common";
import { Footer } from "./footer";
import { FooterText } from "./footer-text";
import { Tags } from "./tags";

interface CardFooterProps {
  file: File;
}

export const useCardFooter = (file: File) => {
  const stores = useStores();

  const hasTags = file?.tags?.length > 0;
  const showFileName = stores.home.showFileName && !!file?.originalName;

  return {
    footerOffset: showFileName ? (hasTags ? "3.5rem" : "1.5rem") : undefined,
    hasFooter: hasTags || showFileName,
    hasTags,
    showFileName,
  };
};

export const CardFooter = Comp(({ file }: CardFooterProps) => {
  const stores = useStores();

  const { hasFooter, hasTags, showFileName } = useCardFooter(file);

  const nameTranslation = getNameTranslation(file, stores.home.settings.file.translation.language);
  const fileName =
    nameTranslation?.display === "translation" ? nameTranslation.text : file.originalName;

  return !hasFooter ? null : (
    <Footer height={showFileName ? (hasTags ? "4rem" : "1.8rem") : undefined}>
      <View column width="100%" overflow="hidden">
        {showFileName && <FooterText text={fileName} noTooltip />}

        {hasTags && <Tags compact={showFileName} tags={file.tags} />}
      </View>
    </Footer>
  );
});
