import { ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { TRANSLATION_LANGUAGES } from "trabecula/utils/translation";
import {
  Button,
  Comp,
  IconButton,
  ListItem,
  MenuButton,
  Slider,
  Text,
  VideoBookmark,
  VideoBookmarks,
  VideoChapters,
  VideoWaveform,
  View,
} from "medior/components";
import { useStores } from "medior/store";
import { colors, makeClasses, seekToFraction, toast, Toaster } from "medior/utils/client";
import { CONSTANTS, Fmt, round, throttle } from "medior/utils/common";
import type { VideoChapter } from "medior/utils/server/ffmpeg";
import { VideoContext } from "medior/views";
import { CustomSlider } from "./video-control-slider";

export const VideoControls = Comp(() => {
  const stores = useStores();
  const store = stores.carousel;

  const { css } = useClasses(null);

  const videoContext = useContext(VideoContext);

  const [lastPlayingState, setLastPlayingState] = useState(false);
  const [toaster] = useState(() => new Toaster());

  const activeFile = store.getActiveFile();
  const bookmarks = activeFile?.bookmarks ?? [];
  const hasAudio = Boolean(activeFile?.audioCodec) && activeFile.audioCodec !== "None";
  const hasTranscript = Boolean(activeFile?.transcription?.segments?.length);
  const hasCaptions = hasTranscript || store.subtitleTracks.length > 0;
  const isCaptionsActive = store.isCaptionsVisible && hasCaptions;
  const translationLanguage = TRANSLATION_LANGUAGES.find(
    ({ value }) => value === stores.home.settings.file.translation.language,
  )?.label;

  const goToFrame = (frame: number) => {
    store.setIsPlaying(false);
    setCurFrame(frame);
    seekVideoPlayer(frame);
    toaster.toast(`Frame: ${Fmt.commas(frame)}`);
  };

  const goToNextFrame = () => goToFrame(Math.min(store.curFrame + 1, activeFile?.totalFrames));

  const goToPrevFrame = () => goToFrame(Math.max(store.curFrame - 1, 1));

  const handleAddBookmark = async (onClose: () => void) => {
    onClose();

    const res = await store.addBookmark();
    if (!res.success) toast.error(res.error);
    else toaster.toast(`Bookmark: ${Fmt.duration(res.data)}`);
  };

  const handleBookmarkSeek = (bookmark: VideoBookmark) => seekToTime(bookmark.time);

  const handleBookmarkSelect = (bookmark: VideoBookmark, onClose: () => void) => {
    onClose();
    seekToTime(bookmark.time);
  };

  const handleChapterSeek = (chapter: VideoChapter) => seekToTime(chapter.start);

  const handleFindSimilarAudio = () =>
    stores.file.similarity.openAudio({
      end: Fmt.frameToSec(store.markOut, activeFile.playbackFrameRate),
      fileId: activeFile.id,
      start: Fmt.frameToSec(store.markIn, activeFile.playbackFrameRate),
    });

  const handleFrameSeek = (frame: number) => {
    if (store.isPlaying) {
      setLastPlayingState(true);
      store.setIsPlaying(false);
    }

    setCurFrame(frame);

    if (store.requiresTranscoding) transcode(frame);
    else seekVideoPlayer(frame);
  };

  const handleFrameSeekCommit = (frame: number) => {
    if (store.requiresTranscoding) {
      setCurFrame(frame);
      seekVideoPlayer(frame);
    }

    if (lastPlayingState) {
      store.setIsPlaying(true);
      setLastPlayingState(false);
    }
  };

  const handleWaveformSeek = useCallback(
    (time: number) => {
      const frame = round(time * activeFile.playbackFrameRate, 0);

      setCurFrame(frame);

      if (store.requiresTranscoding) transcode(frame);
      else if (videoContext?.current) videoContext.current.currentTime = time;
    },
    [activeFile?.id],
  );

  const getNewMark = (frame: number) =>
    store.videoMarks.map((m) => m.value).includes(frame) ? null : frame;

  const handleMarkInChange = () => {
    const newMarkIn = getNewMark(store.curFrame);

    if (![newMarkIn, store.markOut].includes(null) && newMarkIn > store.markOut)
      return toast.error("Mark In (A) must be before Mark Out (B)");

    store.setMarkIn(newMarkIn);
    toaster.toast(
      newMarkIn === null ? "Mark In (A) Cleared" : `Mark In (A): ${Fmt.commas(newMarkIn)}`,
    );
  };

  const handleMarkOutChange = () => {
    const newMarkOut = getNewMark(store.curFrame);

    if (![store.markIn, newMarkOut].includes(null) && newMarkOut < store.markIn)
      return toast.error("Mark Out (B) must be after Mark In (A)");

    store.setMarkOut(newMarkOut);
    toaster.toast(
      newMarkOut === null ? "Mark Out (B) Cleared" : `Mark Out (B): ${Fmt.commas(newMarkOut)}`,
    );
  };

  const handleRemoveBookmark = async (id: string, onClose: () => void) => {
    onClose();

    const res = await store.removeBookmark(id);
    if (!res.success) toast.error(res.error);
  };

  const handleSubtitleTrack = async (id: string, onClose: () => void) => {
    onClose();

    const res = await store.selectSubtitleTrack({ id, remember: true });
    if (!res.success) toast.error(res.error);
  };

  const handleTranslateCaptions = async (onClose: () => void, force = false) => {
    onClose();

    const res = await store.translateCaptions({ force });
    if (!res.success) toast.error(res.error);
  };

  const handleTranscodeBitrateCommit = () => {
    if (store.requiresTranscoding) seekVideoPlayer(store.curFrame);
  };

  const resetPlaybackRate = () => store.setPlaybackRate(1);

  const seekVideoPlayer = (frame: number) => {
    if (store.requiresTranscoding)
      store.transcodeVideo({
        seekTime: Fmt.frameToSec(frame, activeFile.playbackFrameRate),
      });
    else seekToFraction(videoContext?.current, frame / activeFile.totalFrames);
  };

  const seekToTime = (time: number) => {
    const frame = Math.max(1, round(time * activeFile.playbackFrameRate, 0));

    setCurFrame(frame);
    seekVideoPlayer(frame);
  };

  const setCurFrame = (frame: number) => store.setCurFrame(frame, activeFile.playbackFrameRate);

  const transcode = useMemo(
    () =>
      throttle(async (frame: number) => {
        if (store.activeFileId !== activeFile?.id || store.curFrame !== frame) return;

        return await store.transcodeVideo({
          onFirstFrames: () => setCurFrame(frame),
          seekTime: Fmt.frameToSec(frame, activeFile.playbackFrameRate),
        });
      }, 200),
    [activeFile?.id],
  );

  return (
    <View
      row
      spacing="0.5rem"
      position={store.isPinned ? undefined : "absolute"}
      opacity={store.isPinned ? 1 : store.isMouseMoving ? 0.3 : 0}
      className={css.videoControlBar}
    >
      <IconButton name={store.isPlaying ? "Pause" : "PlayArrow"} onClick={store.toggleIsPlaying} />

      <View row>
        <IconButton name="SkipPrevious" onClick={goToPrevFrame} />

        <IconButton name="SkipNext" onClick={goToNextFrame} />
      </View>

      <View row>
        <Button
          text="A"
          onClick={handleMarkInChange}
          fontWeight={600}
          fontSize="0.9em"
          color="transparent"
          textColor={
            store.markIn !== null
              ? store.markOut !== null
                ? colors.custom.green
                : colors.custom.orange
              : colors.custom.lightGrey
          }
        />

        <Button
          text="B"
          onClick={handleMarkOutChange}
          fontWeight={600}
          fontSize="0.9em"
          color="transparent"
          textColor={
            store.markOut !== null
              ? store.markIn !== null
                ? colors.custom.green
                : colors.custom.orange
              : colors.custom.lightGrey
          }
        />

        <IconButton
          name="Hearing"
          onClick={handleFindSimilarAudio}
          disabled={!hasAudio || store.markIn === null || store.markOut === null}
          tooltip="Find Similar Audio (A to B)"
        />
      </View>

      <MenuButton
        icon="Bookmarks"
        color={bookmarks.length ? colors.custom.yellow : colors.custom.lightGrey}
        tooltip="Bookmarks"
        anchorOrigin={{ horizontal: "left", vertical: "top" }}
        transformOrigin={{ horizontal: "left", vertical: "bottom" }}
        keepMounted={false}
      >
        {(onClose) => [
          <ListItem
            key="add"
            text={
              <PlaybackPosition>
                {({ curTime }) => `Add Bookmark at ${Fmt.duration(curTime)}`}
              </PlaybackPosition>
            }
            icon="BookmarkAdd"
            onClick={() => handleAddBookmark(onClose)}
          />,

          ...bookmarks.map((bookmark) => (
            <ListItem
              key={bookmark.id}
              text={Fmt.duration(bookmark.time)}
              icon="Bookmark"
              iconProps={{ color: colors.custom.yellow }}
              onClick={() => handleBookmarkSelect(bookmark, onClose)}
            >
              <ListItem
                text="Remove"
                icon="Delete"
                color={colors.custom.red}
                onClick={() => handleRemoveBookmark(bookmark.id, onClose)}
              />
            </ListItem>
          )),
        ]}
      </MenuButton>

      <View column flex={1} height="100%" justify="center" className={css.progressControl}>
        {store.isWaveformVisible && (
          <PlaybackPosition>
            {({ curTime }) => (
              <VideoWaveform
                currentTime={curTime}
                duration={activeFile.duration}
                onSeek={handleWaveformSeek}
                peaks={activeFile.waveformPeaks}
              />
            )}
          </PlaybackPosition>
        )}

        <PlaybackPosition>
          {({ curFrame }) => (
            <Slider
              value={curFrame}
              setValue={handleFrameSeek}
              onCommit={handleFrameSeekCommit}
              min={1}
              max={activeFile?.totalFrames}
              step={1}
              marks={store.videoMarks}
              valueLabelDisplay="auto"
              valueLabelFormat={(v) => (
                <View column align="center" justify="center" width="7rem">
                  <Text>{`F: ${Fmt.commas(v)} (${round((v / activeFile.totalFrames) * 100, 0)}%)`}</Text>

                  <Text>{`${Fmt.duration(Fmt.frameToSec(v, activeFile.playbackFrameRate))}`}</Text>
                </View>
              )}
              className={css.slider}
            />
          )}
        </PlaybackPosition>

        {store.chapters.length > 0 && (
          <VideoChapters
            chapters={store.chapters}
            duration={activeFile.duration}
            onSeek={handleChapterSeek}
          />
        )}

        {bookmarks.length > 0 && (
          <VideoBookmarks
            bookmarks={bookmarks}
            duration={activeFile.duration}
            onSeek={handleBookmarkSeek}
          />
        )}
      </View>

      <View row align="center">
        <IconButton
          name={isCaptionsActive ? "ClosedCaption" : "ClosedCaptionOff"}
          onClick={store.toggleCaptions}
          disabled={!hasCaptions}
          iconProps={{
            color: isCaptionsActive ? colors.custom.lightBlue : colors.custom.lightGrey,
          }}
          tooltip={isCaptionsActive ? "Hide Captions" : "Show Captions"}
        />

        {hasCaptions && (
          <MenuButton
            icon="Subtitles"
            color={colors.custom.lightGrey}
            tooltip="Subtitle Track"
            anchorOrigin={{ horizontal: "right", vertical: "top" }}
            transformOrigin={{ horizontal: "right", vertical: "bottom" }}
          >
            {(onClose) => [
              ...[
                ...(hasTranscript ? [{ id: "", label: "Transcript" }] : []),
                ...store.subtitleTracks,
              ].map((track) => (
                <ListItem
                  key={track.id}
                  text={track.label}
                  icon={
                    store.subtitleTrackId === track.id
                      ? "RadioButtonChecked"
                      : "RadioButtonUnchecked"
                  }
                  onClick={() => handleSubtitleTrack(track.id, onClose)}
                />
              )),

              ...(store.captionTranslation
                ? [
                    <ListItem
                      key="translation"
                      text={`Show ${translationLanguage} Translation`}
                      icon={store.isTranslationVisible ? "CheckBox" : "CheckBoxOutlineBlank"}
                      onClick={store.toggleTranslation}
                    />,
                    <ListItem
                      key="retranslate"
                      text="Translate Again"
                      icon="Refresh"
                      onClick={() => handleTranslateCaptions(onClose, true)}
                    />,
                  ]
                : [
                    <ListItem
                      key="translate"
                      text={`Translate to ${translationLanguage}`}
                      icon="Translate"
                      onClick={() => handleTranslateCaptions(onClose)}
                    />,
                  ]),
            ]}
          </MenuButton>
        )}

        <IconButton
          name="GraphicEq"
          onClick={store.toggleWaveform}
          disabled={!activeFile.waveformPeaks?.length}
          iconProps={{
            color: store.isWaveformShown ? colors.custom.lightBlue : colors.custom.lightGrey,
          }}
          tooltip={store.isWaveformShown ? "Hide Waveform" : "Show Waveform"}
        />

        <CustomSlider
          value={store.volume}
          setValue={store.setVolumePreference}
          disabled={activeFile.audioCodec === "None"}
          min={0}
          max={1}
          step={0.01}
        >
          <IconButton
            name={
              store.volume > 0.65
                ? "VolumeUp"
                : store.volume > 0.3
                  ? "VolumeDown"
                  : store.volume > 0
                    ? "VolumeMute"
                    : "VolumeOff"
            }
            onClick={store.toggleMute}
          />
        </CustomSlider>

        <CustomSlider
          value={store.playbackRate}
          setValue={store.setPlaybackRate}
          min={0.01}
          max={3}
          step={0.01}
        >
          <Button
            text={`${store.playbackRate.toFixed(2)}x`}
            onClick={resetPlaybackRate}
            color="transparent"
            fontSize="0.9em"
          />
        </CustomSlider>

        {store.requiresTranscoding && (
          <CustomSlider
            value={store.transcodeBitrate}
            setValue={store.setTranscodeBitrate}
            onCommit={handleTranscodeBitrateCommit}
            min={0.5}
            max={12}
            step={0.5}
          >
            <Button
              text={`${store.transcodeBitrate.toFixed(1)}M`}
              icon="Speed"
              color="transparent"
              fontSize="0.9em"
            />
          </CustomSlider>
        )}
      </View>

      <View column>
        <PlaybackPosition>
          {({ curTime }) => (
            <Text color={colors.custom.white} fontSize="0.8em">
              {Fmt.duration(curTime)}
            </Text>
          )}
        </PlaybackPosition>

        <Text color={colors.custom.lightGrey} fontSize="0.8em">
          {Fmt.duration(activeFile?.duration)}
        </Text>
      </View>
    </View>
  );
});

interface PlaybackPositionProps {
  children: (position: { curFrame: number; curTime: number }) => ReactNode;
}

/** Renders what shows the playback position, which changes every progress tick, so only it re-renders instead of the whole control bar. */
const PlaybackPosition = Comp(({ children }: PlaybackPositionProps) => {
  const stores = useStores();
  const store = stores.carousel;

  return <>{children({ curFrame: store.curFrame, curTime: store.curTime })}</>;
});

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
