import { useState } from "react";
import {
  Button,
  Comp,
  Icon,
  IconName,
  ProgressCircle,
  Settings,
  Text,
  View,
} from "medior/components";
import { colors, CssColor, useCancellableLoad } from "medior/utils/client";
import { Fmt } from "medior/utils/common";
import { getIsAudio, getIsVideo, rpc } from "medior/utils/server";

export interface SelectedFilesInfoProps {
  isLoading: boolean;
  onCancel: () => void;
  totalAudio: number;
  totalAudioSize: number;
  totalFiles: number;
  totalFilesSize: number;
  totalImages: number;
  totalImagesSize: number;
  totalVideos: number;
  totalVideosSize: number;
}

export const SelectedFilesInfo = Comp(
  ({
    isLoading,
    onCancel,
    totalAudio,
    totalAudioSize,
    totalFiles,
    totalFilesSize,
    totalImages,
    totalImagesSize,
    totalVideos,
    totalVideosSize,
  }: SelectedFilesInfoProps) => (
    <View column padding={{ all: "0.4rem 0.8rem" }}>
      {isLoading ? (
        <View column align="center" spacing="0.5rem">
          <ProgressCircle color="inherit" size={20} variant="indeterminate" />

          <Button text="Cancel" icon="Close" onClick={onCancel} />
        </View>
      ) : (
        <Settings.LabelColumns>
          {totalVideos > 0 ? (
            <FileTypeRow
              label="Videos"
              icon="Videocam"
              color={colors.custom.purple}
              count={totalVideos}
              size={totalVideosSize}
            />
          ) : null}

          {totalImages > 0 ? (
            <FileTypeRow
              label="Images"
              icon="Image"
              color={colors.custom.blue}
              count={totalImages}
              size={totalImagesSize}
            />
          ) : null}

          {totalAudio > 0 ? (
            <FileTypeRow
              label="Audio"
              icon="MusicNote"
              color={colors.custom.green}
              count={totalAudio}
              size={totalAudioSize}
            />
          ) : null}

          {totalFiles > 0 ? (
            <FileTypeRow
              label="Files"
              icon="Folder"
              color={colors.custom.red}
              count={totalFiles}
              size={totalFilesSize}
            />
          ) : (
            <Text>{"No files selected"}</Text>
          )}
        </Settings.LabelColumns>
      )}
    </View>
  ),
);

export const useFileInfo = () => {
  const load = useCancellableLoad();

  const [totalAudio, setTotalAudio] = useState(0);
  const [totalAudioSize, setTotalAudioSize] = useState(0);
  const [totalFiles, setTotalFiles] = useState(0);
  const [totalFilesSize, setTotalFilesSize] = useState(0);
  const [totalImages, setTotalImages] = useState(0);
  const [totalImagesSize, setTotalImagesSize] = useState(0);
  const [totalVideos, setTotalVideos] = useState(0);
  const [totalVideosSize, setTotalVideosSize] = useState(0);

  const loadFileInfo = (fileIds: string[]) =>
    load.run(async (signal) => {
      const res = await rpc.listFile(
        { args: { filter: { id: fileIds }, withCount: false } },
        { signal },
      );

      signal.throwIfAborted();

      if (!res?.success) throw new Error(res.error);

      const [audio, images, videos, audioSize, imagesSize, videosSize] = res.data.items.reduce(
        (acc, cur) => {
          const index = getIsAudio(cur.ext) ? 0 : getIsVideo(cur.ext) ? 2 : 1;

          acc[index]++;
          acc[index + 3] += cur.size;

          return acc;
        },
        [0, 0, 0, 0, 0, 0],
      );

      setTotalAudio(audio);
      setTotalAudioSize(audioSize);
      setTotalImages(images);
      setTotalImagesSize(imagesSize);
      setTotalVideos(videos);
      setTotalVideosSize(videosSize);
      setTotalFiles(audio + images + videos);
      setTotalFilesSize(audioSize + imagesSize + videosSize);
    });

  const fileInfo: SelectedFilesInfoProps = {
    isLoading: load.isLoading,
    onCancel: load.cancel,
    totalAudio,
    totalAudioSize,
    totalFiles,
    totalFilesSize,
    totalImages,
    totalImagesSize,
    totalVideos,
    totalVideosSize,
  };

  return { fileInfo, loadFileInfo };
};

const FileTypeRow = Comp(
  (props: { color: CssColor; count: number; icon: IconName; label: string; size: number }) => {
    return (
      <Settings.Field
        label={
          <View row align="center" spacing="0.5rem">
            <Icon name={props.icon} color={props.color} />

            <Text fontWeight={600} color={props.color}>
              {props.label}
            </Text>
          </View>
        }
        spacing="0.5rem"
        wide
      >
        <View row flex={1} height="2rem" align="center" justify="space-between" spacing="1rem">
          <Text>{Fmt.commas(props.count)}</Text>

          <Text>{"-"}</Text>

          <Text>{Fmt.bytes(props.size)}</Text>
        </View>
      </Settings.Field>
    );
  },
);
