/**
 * Reels & Shorts AutoScroll — Video finish detection
 * Shared by the Instagram and YouTube content scripts.
 *
 * Reels and Shorts carry the `loop` attribute, so "ended" never fires
 * for them. A jump from the final second back to the start counts as a
 * finished play. "ended" is still handled for non-looping videos.
 */

/**
 * Call onFinish each time `video` finishes a play-through.
 * @param {HTMLVideoElement} video
 * @param {() => void} onFinish
 * @returns {() => void} removes the listeners
 */
function watchVideoFinish(video, onFinish) {
  let lastTime = video.currentTime;

  const onTimeUpdate = () => {
    const t = video.currentTime;
    const dur = video.duration;
    if (dur > 0 && lastTime > dur - 1 && t < 1) onFinish();
    lastTime = t;
  };

  // A reused element switching to a new video restarts at 0; that is not a
  // loop. MediaSource players may swap media without a new "loadstart",
  // so a duration change resets too.
  const onNewMedia = () => { lastTime = 0; };

  video.addEventListener('ended', onFinish);
  video.addEventListener('timeupdate', onTimeUpdate);
  video.addEventListener('loadstart', onNewMedia);
  video.addEventListener('durationchange', onNewMedia);

  return () => {
    video.removeEventListener('ended', onFinish);
    video.removeEventListener('timeupdate', onTimeUpdate);
    video.removeEventListener('loadstart', onNewMedia);
    video.removeEventListener('durationchange', onNewMedia);
  };
}
