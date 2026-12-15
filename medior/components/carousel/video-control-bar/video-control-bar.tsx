import { ReactNode } from "react";
import { Button, Comp, IconButton, Slider, SliderProps, Text, View } from "medior/components";
import { colors, makeClasses } from "medior/utils/client";
import { CONSTANTS, Fmt, round } from "medior/utils/common";
import { CustomSlider } from "../video-control-slider";
import { PlaybackPosition } from "./playback-position";
import { VideoPosition } from "./video-position";

export interface VideoControlBarProps {
  actions?: ReactNode;
  duration: number;
  extras?: ReactNode;
  frameRate: number;
  getPosition: () => VideoPosition;
  isPlaying: boolean;
  isVolumeDisabled?: boolean;
  marks?: SliderProps["marks"];
  onFrameStep: (frame: number) => void;
  onSeek: (frame: number) => void;
  onSeekCommit: (frame: number) => void;
  onToggleMute: () => void;
  onTogglePlaying: () => void;
  opacity?: number;
  options?: ReactNode;
  playbackRate: number;
  position?: "absolute" | "relative";
  progressBelow?: ReactNode;
  renderProgressAbove?: (position: VideoPosition) => ReactNode;
  setPlaybackRate: (rate: number) => void;
  setVolume: (volume: number) => void;
  totalFrames: number;
  volume: number;
}

export const VideoControlBar = Comp(
  ({
    actions,
    duration,
    extras,
    frameRate,
    getPosition,
    isPlaying,
    isVolumeDisabled,
    marks,
    onFrameStep,
    onSeek,
    onSeekCommit,
    onToggleMute,
    onTogglePlaying,
    opacity = 1,
    options,
    playbackRate,
    position,
    progressBelow,
    renderProgressAbove,
    setPlaybackRate,
    setVolume,
    totalFrames,
    volume,
  }: VideoControlBarProps) => {
    const { css } = useClasses(null);

    const goToNextFrame = () => onFrameStep(Math.min(getPosition().curFrame + 1, totalFrames));

    const goToPrevFrame = () => onFrameStep(Math.max(getPosition().curFrame - 1, 1));

    const resetPlaybackRate = () => setPlaybackRate(1);

    return (
      <View
        row
        spacing="0.5rem"
        position={position}
        opacity={opacity}
        className={css.videoControlBar}
      >
        <IconButton name={isPlaying ? "Pause" : "PlayArrow"} onClick={onTogglePlaying} />

        <View row>
          <IconButton name="SkipPrevious" onClick={goToPrevFrame} />

          <IconButton name="SkipNext" onClick={goToNextFrame} />
        </View>

        {actions}

        <View column flex={1} height="100%" justify="center" className={css.progressControl}>
          {renderProgressAbove && (
            <PlaybackPosition getPosition={getPosition}>{renderProgressAbove}</PlaybackPosition>
          )}

          <PlaybackPosition getPosition={getPosition}>
            {({ curFrame }) => (
              <Slider
                value={curFrame}
                setValue={onSeek}
                onCommit={onSeekCommit}
                min={1}
                max={totalFrames}
                step={1}
                marks={marks}
                valueLabelDisplay="auto"
                valueLabelFormat={(v) => (
                  <View column align="center" justify="center" width="7rem">
                    <Text>{`F: ${Fmt.commas(v)} (${round((v / totalFrames) * 100, 0)}%)`}</Text>

                    <Text>{`${Fmt.duration(Fmt.frameToSec(v, frameRate))}`}</Text>
                  </View>
                )}
                className={css.slider}
              />
            )}
          </PlaybackPosition>

          {progressBelow}
        </View>

        <View row align="center">
          {options}

          <CustomSlider
            value={volume}
            setValue={setVolume}
            disabled={isVolumeDisabled}
            min={0}
            max={1}
            step={0.01}
          >
            <IconButton
              name={
                volume > 0.65
                  ? "VolumeUp"
                  : volume > 0.3
                    ? "VolumeDown"
                    : volume > 0
                      ? "VolumeMute"
                      : "VolumeOff"
              }
              onClick={onToggleMute}
            />
          </CustomSlider>

          <CustomSlider
            value={playbackRate}
            setValue={setPlaybackRate}
            min={0.01}
            max={3}
            step={0.01}
          >
            <Button
              text={`${playbackRate.toFixed(2)}x`}
              onClick={resetPlaybackRate}
              color="transparent"
              fontSize="0.9em"
            />
          </CustomSlider>

          {extras}
        </View>

        <View column>
          <PlaybackPosition getPosition={getPosition}>
            {({ curTime }) => (
              <Text color={colors.custom.white} fontSize="0.8em">
                {Fmt.duration(curTime)}
              </Text>
            )}
          </PlaybackPosition>

          <Text color={colors.custom.lightGrey} fontSize="0.8em">
            {Fmt.duration(duration)}
          </Text>
        </View>
      </View>
    );
  },
);

const useClasses = makeClasses({
  progressControl: {
    position: "relative",
  },
  slider: {
    marginBottom: 0,
  },
  videoControlBar: {
    "&:hover": { opacity: 1 },
    alignItems: "center",
    backgroundColor: "rgb(0, 0, 0, 0.5)",
    bottom: 0,
    cursor: "default",
    height: CONSTANTS.CAROUSEL.VIDEO.CONTROLS_HEIGHT,
    justifyContent: "space-between",
    left: 0,
    padding: "0 1rem",
    right: 0,
    width: "100%",
    zIndex: 5,
  },
});
