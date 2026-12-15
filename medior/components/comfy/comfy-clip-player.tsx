import { KeyboardEvent, MutableRefObject, useRef, useState } from "react";
import {
  Comp,
  CropBox,
  CropRect,
  IconButton,
  Text,
  VideoControlBar,
  View,
} from "medior/components";
import { useVideoPlayback, VideoProgress } from "medior/components/carousel/hooks";
import { useStores } from "medior/store";
import { colors, makeClasses, toast, Toaster, useElementResize } from "medior/utils/client";
import { CONSTANTS, dayjs, Fmt, matchesHotkey, round } from "medior/utils/common";
import { useFullscreen } from "./hooks";

const MIN_CROP_PIXELS = 16;

const DEFAULT_FRAME_RATE = 24;

const VOLUME_STEP = 0.05;

export interface ComfyClipPlayerProps {
  fieldId: string;
  videoRef: MutableRefObject<HTMLVideoElement>;
}

export const ComfyClipPlayer = Comp(({ fieldId, videoRef }: ComfyClipPlayerProps) => {
  const stores = useStores();
  const editor = stores.comfy.editor;

  const [curTime, setCurTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isUnplayable, setIsUnplayable] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [toaster] = useState(() => new Toaster());
  const [unmutedVolume, setUnmutedVolume] = useState(1);
  const [volume, setVolume] = useState(1);

  const { isFullscreen, toggleFullscreen } = useFullscreen();

  const { css } = useClasses({ isFullscreen });

  const playerRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const wasPlaying = useRef(false);

  const draft = editor.clipDrafts[fieldId];
  const source = draft.source;
  const isSending = !!editor.sends[fieldId]?.isSending;
  const frameRate = source.fps || DEFAULT_FRAME_RATE;
  const totalFrames = Math.max(1, Math.round(duration * frameRate));
  const crop = draft.crop ?? { height: source.height, left: 0, top: 0, width: source.width };

  const surface = useElementResize(surfaceRef, source);
  const scale = Math.min(surface.width / source.width, surface.height / source.height) || 0;
  const picture = {
    height: source.height * scale,
    left: (surface.width - source.width * scale) / 2,
    top: (surface.height - source.height * scale) / 2,
    width: source.width * scale,
  };

  const getPosition = () => ({
    curFrame: Math.max(1, Math.round(curTime * frameRate)),
    curTime,
  });

  const seekToFrame = (frame: number) => {
    const time = Math.min(frame / frameRate, duration);

    videoRef.current.currentTime = time;
    setCurTime(time);
  };

  const seekBySeconds = (seconds: number) => {
    const time = Math.max(0, Math.min(duration, curTime + seconds));
    const percent = duration ? round((time / duration) * 100, 0) : 0;

    videoRef.current.currentTime = time;
    setCurTime(time);
    toaster.toast(
      `${seconds < 0 ? "-" : "+"}${round(Math.abs(time - curTime))} sec. / ${dayjs.duration(time, "s").format("HH:mm:ss")} (${percent}%)`,
    );
  };

  const handleCrop = (rect: CropRect) => editor.setClipCrop(fieldId, rect);

  const handleEnded = () => setIsPlaying(false);

  const handleError = (error: Error) => {
    setIsPlaying(false);
    if (error.name !== "AbortError") toast.error(error.message);
  };

  const handleFrameStep = (frame: number) => {
    setIsPlaying(false);
    seekToFrame(frame);
    toaster.toast(`Frame: ${Fmt.commas(frame)}`);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const hotkeys = stores.home.settings.hotkeys.carousel;
    const keys = [
      "nextFrame",
      "playPause",
      "previousFrame",
      "seekBackward30Seconds",
      "seekBackward3Seconds",
      "seekForward30Seconds",
      "seekForward3Seconds",
      ...(source.audio ? (["volumeDown", "volumeUp"] as const) : []),
    ] as const;
    if (!keys.some((key) => matchesHotkey(event, hotkeys[key]))) return;

    event.preventDefault();
    event.stopPropagation();

    const { curFrame } = getPosition();

    if (matchesHotkey(event, hotkeys.playPause)) handleTogglePlaying();
    else if (matchesHotkey(event, hotkeys.previousFrame))
      handleFrameStep(Math.max(curFrame - 1, 1));
    else if (matchesHotkey(event, hotkeys.nextFrame))
      handleFrameStep(Math.min(curFrame + 1, totalFrames));
    else if (matchesHotkey(event, hotkeys.seekBackward3Seconds)) seekBySeconds(-3);
    else if (matchesHotkey(event, hotkeys.seekForward3Seconds)) seekBySeconds(3);
    else if (matchesHotkey(event, hotkeys.seekBackward30Seconds)) seekBySeconds(-30);
    else if (matchesHotkey(event, hotkeys.seekForward30Seconds)) seekBySeconds(30);
    else if (matchesHotkey(event, hotkeys.volumeUp)) setVolume(Math.min(1, volume + VOLUME_STEP));
    else setVolume(Math.max(0, volume - VOLUME_STEP));
  };

  const handleProgress = ({ playedSeconds }: VideoProgress) => setCurTime(playedSeconds);

  const handleReady = (video: HTMLVideoElement) => setDuration(video.duration || 0);

  const handleSeek = (frame: number) => {
    if (isPlaying) {
      wasPlaying.current = true;
      setIsPlaying(false);
    }

    seekToFrame(frame);
  };

  const handleSeekCommit = () => {
    if (wasPlaying.current) {
      wasPlaying.current = false;
      setIsPlaying(true);
    }
  };

  const handleToggleMute = () => {
    if (volume > 0) {
      setUnmutedVolume(volume);
      setVolume(0);
    } else setVolume(unmutedVolume || 1);
  };

  const handleTogglePlaying = () => setIsPlaying(!isPlaying);

  const handleSurfacePointerDown = () => playerRef.current.focus();

  const handleVideoError = () => {
    setIsPlaying(false);
    setIsUnplayable(true);
  };

  const { handleCanPlay } = useVideoPlayback({
    isPlaying,
    onError: handleError,
    onProgress: handleProgress,
    onReady: handleReady,
    playbackRate,
    videoRef,
    volume,
  });

  return (
    <View
      ref={playerRef}
      column
      position={isFullscreen ? "fixed" : "relative"}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      className={css.player}
    >
      <View
        ref={surfaceRef}
        position="relative"
        onPointerDownCapture={handleSurfacePointerDown}
        className={css.surface}
      >
        <View
          component="video"
          ref={videoRef}
          src={draft.path}
          preload="auto"
          muted={volume === 0}
          onCanPlay={handleCanPlay}
          onEnded={handleEnded}
          onError={handleVideoError}
          width="100%"
          height="100%"
        />

        {isUnplayable ? (
          <View column align="center" justify="center" className={css.notice}>
            <Text preset="sub-text" whiteSpace="normal">
              {"This video can't play here, so it can't be cropped. Type the times instead."}
            </Text>
          </View>
        ) : (
          scale > 0 && (
            <CropBox
              crop={crop}
              setCrop={handleCrop}
              disabled={isSending}
              maskSpread={Math.max(surface.height, surface.width)}
              minSize={MIN_CROP_PIXELS}
              picture={picture}
              size={source}
            />
          )
        )}
      </View>

      <VideoControlBar
        duration={duration}
        frameRate={frameRate}
        getPosition={getPosition}
        isPlaying={isPlaying}
        isVolumeDisabled={!source.audio}
        onFrameStep={handleFrameStep}
        onSeek={handleSeek}
        onSeekCommit={handleSeekCommit}
        onToggleMute={handleToggleMute}
        onTogglePlaying={handleTogglePlaying}
        playbackRate={playbackRate}
        position="relative"
        setPlaybackRate={setPlaybackRate}
        setVolume={setVolume}
        totalFrames={totalFrames}
        volume={volume}
        extras={
          <IconButton
            name={isFullscreen ? "FullscreenExit" : "Fullscreen"}
            tooltip={isFullscreen ? "Exit Full Screen" : "Full Screen"}
            onClick={toggleFullscreen}
          />
        }
      />
    </View>
  );
});

interface ClassesProps {
  isFullscreen: boolean;
}

const useClasses = makeClasses((props: ClassesProps) => ({
  notice: {
    position: "absolute",
    inset: 0,
    padding: "1rem",
    textAlign: "center",
  },
  player: {
    flexShrink: 0,
    borderRadius: props.isFullscreen ? 0 : "0.3rem",
    overflow: "hidden",
    outline: "none",
    backgroundColor: props.isFullscreen ? colors.background : undefined,
    inset: props.isFullscreen ? `${CONSTANTS.WINDOW.TITLE_BAR.HEIGHT}px 0 0` : undefined,
    zIndex: props.isFullscreen ? 1400 : undefined,
  },
  surface: {
    width: "100%",
    maxHeight: props.isFullscreen ? "none" : "60vh",
    aspectRatio: props.isFullscreen ? "auto" : "16 / 9",
    flex: props.isFullscreen ? 1 : undefined,
    minHeight: 0,
    backgroundColor: colors.background,
    overflow: "hidden",
  },
}));
