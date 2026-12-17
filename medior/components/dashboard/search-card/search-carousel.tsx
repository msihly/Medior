import { useEffect, useState } from "react";
import { Comp, View } from "medior/components";
import { makeClasses } from "medior/utils/client";
import { ResultItem } from "./result-item";
import { CarouselSlide } from "./search-carousel/carousel-slide";
import { PageDots } from "./search-carousel/page-dots";

interface SearchCarouselProps {
  items: ResultItem[];
  landscape: boolean;
  onPageChange: (page: number) => Promise<boolean>;
  page: number;
  pageCount: number;
  seconds: number;
}

export const SearchCarousel = Comp(
  ({ items, landscape, onPageChange, page, pageCount, seconds }: SearchCarouselProps) => {
    const { css } = useClasses(null);

    const [isHovered, setIsHovered] = useState(false);
    const [position, setPosition] = useState({ index: 0, page });

    const activeIndex = position.page === page ? position.index % items.length : 0;
    const hasPages = pageCount > 1;
    const slides = items
      .map((item, index) => {
        const distance = (index - activeIndex + items.length) % items.length;

        return {
          index,
          item,
          offset: distance > items.length / 2 ? distance - items.length : distance,
        };
      })
      .filter(({ offset }) => Math.abs(offset) <= 1);

    const handleAdvance = async () => {
      if (activeIndex < items.length - 1) setPosition({ index: activeIndex + 1, page });
      else if (!hasPages || !(await onPageChange(page < pageCount ? page + 1 : 1)))
        setPosition({ index: 0, page });
    };

    const handleMouseEnter = () => setIsHovered(true);

    const handleMouseLeave = () => setIsHovered(false);

    const handleSelect = (index: number) => setPosition({ index, page });

    useEffect(() => {
      if (isHovered || (items.length < 2 && !hasPages)) return;

      const timer = setTimeout(handleAdvance, seconds * 1000);

      return () => clearTimeout(timer);
    }, [hasPages, isHovered, items.length, page, pageCount, position, seconds]);

    return (
      <View
        column
        flex={1}
        minHeight={0}
        spacing="0.3rem"
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        <View flex={1} minHeight={0} overflow="hidden" position="relative" className={css.slides}>
          {slides.map(({ index, item, offset }) => (
            <CarouselSlide
              key={item.id}
              index={index}
              item={item}
              landscape={landscape}
              offset={offset}
              onSelect={handleSelect}
            />
          ))}
        </View>

        {hasPages && <PageDots count={pageCount} page={page} onChange={onPageChange} />}
      </View>
    );
  },
);

const useClasses = makeClasses({
  slides: {
    containerType: "size",
  },
});
