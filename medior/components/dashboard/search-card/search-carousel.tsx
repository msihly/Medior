import { useEffect, useState } from "react";
import { Comp, FileBase, Text, View } from "medior/components";
import { ResultItem } from "./result-item";

interface SearchCarouselProps {
  items: ResultItem[];
  seconds: number;
}

export const SearchCarousel = Comp(({ items, seconds }: SearchCarouselProps) => {
  const [index, setIndex] = useState(0);
  const [isHovered, setIsHovered] = useState(false);

  const item = items[index % items.length];

  useEffect(() => {
    if (isHovered || items.length < 2) return;

    const timer = setInterval(() => setIndex((current) => current + 1), seconds * 1000);

    return () => clearInterval(timer);
  }, [isHovered, items.length, seconds]);

  const handleMouseEnter = () => setIsHovered(true);

  const handleMouseLeave = () => setIsHovered(false);

  return (
    <View
      column
      flex={1}
      minHeight={0}
      cursor="pointer"
      onClick={item.open}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <View column flex={1} minHeight={0} position="relative">
        {item.image.thumb && (
          <FileBase.Image
            thumb={item.image.thumb}
            fileId={item.image.fileId}
            title={item.label}
            fit="contain"
            autoAnimate
          />
        )}
      </View>

      <Text textAlign="center" padding={{ all: "0.2rem" }}>
        {item.label}
      </Text>
    </View>
  );
});
