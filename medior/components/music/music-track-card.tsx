import { Comp, FileBase, MusicCard, MusicCardProps } from "medior/components";
import { makeTileClickHandler } from "medior/components/files/hooks";
import { File, FileSearch } from "medior/store";
import { Fmt, getMusicTrackTitle } from "medior/utils/common";

export interface MusicTrackCardProps extends Pick<MusicCardProps, "height"> {
  carouselFileIds: string[];
  file: File;
  onPlay: (fileId: string) => void;
  search: FileSearch;
}

export const MusicTrackCard = Comp(
  ({ carouselFileIds, file, height, onPlay, search }: MusicTrackCardProps) => {
    const handlePlay = () => onPlay(file.id);

    const handleSelect = makeTileClickHandler({ id: file.id, select: search.handleSelect });

    return (
      <FileBase.ContextMenu file={file} store={search} carouselFileIds={carouselFileIds}>
        <MusicCard
          name={getMusicTrackTitle(file)}
          details={file.music?.artist}
          cover={file}
          chip={Fmt.duration(file.duration)}
          height={height}
          icon="MusicNote"
          isSelected={search.getIsSelected(file.id)}
          rating={file.rating}
          onOpen={handlePlay}
          onSelect={handleSelect}
        />
      </FileBase.ContextMenu>
    );
  },
);
