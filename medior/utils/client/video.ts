export const seekToFraction = (video: HTMLVideoElement, fraction: number) => {
  if (video?.duration) video.currentTime = fraction * video.duration;
};
