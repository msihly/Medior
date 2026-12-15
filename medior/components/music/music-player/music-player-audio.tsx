import { SyntheticEvent, useEffect, useRef } from "react";
import { Comp, View } from "medior/components";
import { useStores } from "medior/store";

export const MusicPlayerAudio = Comp(() => {
  const stores = useStores();
  const store = stores.music.player;

  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const audio = audioRef.current;
    store.attachAudio(audio);

    return () => {
      store.detachAudio(audio);
    };
  }, []);

  const handleDurationChange = (event: SyntheticEvent<HTMLAudioElement>) =>
    store.setDuration(
      Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0,
    );

  const handlePause = () => store.setIsPlaying(false);

  const handlePlay = () => store.setIsPlaying(true);

  const handleTimeUpdate = (event: SyntheticEvent<HTMLAudioElement>) =>
    store.setCurrentTime(event.currentTarget.currentTime);

  return (
    <View
      component="audio"
      ref={audioRef}
      preload="auto"
      onDurationChange={handleDurationChange}
      onEnded={store.handleEnded}
      onError={store.handleError}
      onLoadedMetadata={store.handleLoadedMetadata}
      onPause={handlePause}
      onPlay={handlePlay}
      onTimeUpdate={handleTimeUpdate}
      display="none"
    />
  );
});
