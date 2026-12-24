import { Comp, View } from "medior/components";
import { makeClasses } from "medior/utils/client";
import { DashboardSearchType } from "medior/utils/common";
import { ResultItem } from "../result-item";

const ASPECT_RATIOS: Record<DashboardSearchType, number> = {
  Book: 2 / 3,
  File: 192 / 220,
  FileCollection: 16 / 9,
  MediaProgram: 2 / 3,
  MusicAlbum: 2 / 3,
  MusicArtist: 2 / 3,
  MusicPlaylist: 2 / 3,
  MusicTrack: 2 / 3,
  Tag: 2 / 3,
};

const LANDSCAPE_ASPECT_RATIO = 16 / 9;

interface CarouselSlideProps {
  index: number;
  item: ResultItem;
  landscape: boolean;
  offset: number;
  onSelect: (index: number) => void;
}

export const CarouselSlide = Comp(
  ({ index, item, landscape, offset, onSelect }: CarouselSlideProps) => {
    const ratio =
      landscape && item.searchType === "MediaProgram"
        ? LANDSCAPE_ASPECT_RATIO
        : ASPECT_RATIOS[item.searchType];

    const { css } = useClasses({ offset, ratio });

    const handleClick = () => onSelect(index);

    return (
      <View className={css.slide} onClick={offset !== 0 ? handleClick : undefined}>
        {item.card}
      </View>
    );
  },
);

interface ClassesProps extends Pick<CarouselSlideProps, "offset"> {
  ratio: number;
}

const useClasses = makeClasses((props: ClassesProps) => ({
  slide: {
    position: "absolute",
    top: 0,
    left: "50%",
    zIndex: props.offset === 0 ? 1 : 0,
    width: `min(calc(100cqh * ${props.ratio}), 70cqw)`,
    height: "100%",
    filter: props.offset === 0 ? "none" : "brightness(0.4)",
    transform: `translateX(calc(-50% + ${props.offset} * max(95%, 50cqw - 20%))) scale(${props.offset === 0 ? 1 : 0.8})`,
    transition: "transform 400ms ease-in-out, filter 400ms ease-in-out",
    cursor: props.offset === 0 ? undefined : "pointer",
    "& > *": {
      pointerEvents: props.offset === 0 ? undefined : "none",
    },
    "&& > *, && > * > *": {
      height: "100%",
    },
  },
}));
