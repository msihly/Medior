import { KeyboardEvent, MutableRefObject, useEffect, useRef, useState } from "react";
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
import { dayjs, Fmt, matchesHotkey, round } from "medior/utils/common";

/** momo-minimax's smallest crop side, in the pixels players show. */
const MIN_CROP_PIXELS = 16;

/** The frame rate frame steps use when the source reports none: MiniMax H3's own, at which every clip is written. */
const DEFAULT_FRAME_RATE = 24;

/** The volume step of the carousel's volume hotkeys. */
const VOLUME_STEP = 0.05;

export interface ComfyClipPlayerProps {
  fieldId: string;
  videoRef: MutableRefObject<HTMLVideoElement>;
}

/**
 * The clip draft's video with Medior's control bar beneath it, so no controls lie over the picture, and a crop box over the picture marking the part the clip keeps.
 * The crop is in the source's upright pixels, as ComfyUI reported its size.
 * Once the player is focused by a click, the carousel's playback hotkeys act on it; the fields around it keep their typing.
 * Full screen puts the window in full screen with the player covering it, so the app's toasts and tooltips still show over it.
 */
export const ComfyClipPlayer = Comp(({ fieldId, videoRef }: ComfyClipPlayerProps) => {
  const stores = useStores();
  const editor = stores.comfy.editor;

  const [curTime, setCurTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isUnplayable, setIsUnplayable] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [toaster] = useState(() => new Toaster());
  const [unmutedVolume, setUnmutedVolume] = useState(1);
  const [volume, setVolume] = useState(1);

  const { css } = useClasses({ isFullscreen });

  const isFullscreenRef = useRef(false);
  const playerRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const wasPlaying = useRef(false);

  isFullscreenRef.current = isFullscreen;

  const draft = editor.clipDrafts[fieldId];
  const source = draft.source;
  const isSending = !!editor.sends[fieldId]?.isSending;
  const frameRate = source.fps || DEFAULT_FRAME_RATE;
  const totalFrames = Math.max(1, Math.round(duration * frameRate));
  const crop = draft.crop ?? { height: source.height, left: 0, top: 0, width: source.width };

  // The video fills the surface and shows the picture whole and centred within it.
  const surface = useElementResize(surfaceRef, source);
  const scale = Math.min(surface.width / source.width, surface.height / source.height) || 0;
  const picture = {
    height: source.height * scale,
    left: (surface.width - source.width * scale) / 2,
    top: (surface.height - source.height * scale) / 2,
    width: source.width * scale,
  };

  // Leaving full screen any other way, such as with Escape, returns the player to the panel, and a player unmounted in full screen, such as while its clip is cut, leaves it.
  useEffect(() => {
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) setIsFullscreen(false);
    };

    document.addEventListener("fullscreenchange", handleFullscreenChange);

    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      if (isFullscreenRef.current && document.fullscreenElement) exitFullscreen();
    };
  }, []);

  const getPosition = () => ({
    curFrame: Math.max(1, Math.round(curTime * frameRate)),
    curTime,
  });

  const seekToFrame = (frame: number) => {
    const time = Math.min(frame / frameRate, duration);

    videoRef.current.currentTime = time;
    setCurTime(time);
  };

  // Moves playback by the seconds within the video and says where it lands, as the carousel's seek hotkeys do.
  const seekBySeconds = (seconds: number) => {
    const time = Math.max(0, Math.min(duration, curTime + seconds));
    const percent = duration ? round((time / duration) * 100, 0) : 0;

    videoRef.current.currentTime = time;
    setCurTime(time);
    toaster.toast(
      `${seconds < 0 ? "-" : "+"}${round(Math.abs(time - curTime))} sec. / ${dayjs.duration(time, "s").format("HH:mm:ss")} (${percent}%)`,
    );
  };

  const exitFullscreen = async () => {
    try {
      await document.exitFullscreen();
    } catch (error) {
      toast.error(error.message);
    }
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

  // The player covers the window with its control bar, so the crop box stays usable.
  const handleFullscreen = async () => {
    if (isFullscreen) await exitFullscreen();
    else {
      try {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
      } catch (error) {
        toast.error(error.message);
      }
    }
  };

  // The carousel's playback hotkeys, from the same settings, with the volume keys only for a video with audio; other keys pass on.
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

  // The video pauses while the slider is dragged and plays again once it's let go, as in the carousel.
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

  // Clicking the picture focuses the player for its hotkeys, since the crop box takes the pointer.
  const handleSurfacePointerDown = () => playerRef.current.focus();

  // A video the browser can't decode shows no picture, so there's nothing to crop on.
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
            onClick={handleFullscreen}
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
  // Full screen, the player covers the window above the app's dialogs and below its tooltips and toasts.
  player: {
    flexShrink: 0,
    borderRadius: props.isFullscreen ? 0 : "0.3rem",
    overflow: "hidden",
    outline: "none",
    backgroundColor: props.isFullscreen ? colors.background : undefined,
    inset: props.isFullscreen ? 0 : undefined,
    zIndex: props.isFullscreen ? 1400 : undefined,
  },
  // The surface keeps the panel's height while the video loads, and clips the shade around the crop box; full screen, it takes all but the control bar.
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
