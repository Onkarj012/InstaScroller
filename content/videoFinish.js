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
  let lastTimeAt = performance.now();

  const onTimeUpdate = () => {
    const t = video.currentTime;
    const dur = video.duration;
    if (dur > 0 && lastTime > dur - 1 && t < 1) onFinish();
    lastTime = t;
    lastTimeAt = performance.now();
  };

  // A loop restart is also a seek, so "seeking" alone can't tell the two
  // apart. A loop only happens once playback reaches the end; anything
  // earlier is the user dragging the progress bar, which must not count.
  const onSeeking = () => {
    const dur = video.duration;
    const elapsed = video.paused ? 0 : (performance.now() - lastTimeAt) / 1000;
    const playedTo = lastTime + elapsed * video.playbackRate;
    if (!(dur > 0 && playedTo >= dur - 0.3)) lastTime = video.currentTime;
  };

  // A reused element switching to a new video restarts at 0; that is not a
  // loop. MediaSource players may swap media without a new "loadstart",
  // so a duration change resets too.
  const onNewMedia = () => { lastTime = 0; };

  video.addEventListener('ended', onFinish);
  video.addEventListener('timeupdate', onTimeUpdate);
  video.addEventListener('seeking', onSeeking);
  video.addEventListener('loadstart', onNewMedia);
  video.addEventListener('durationchange', onNewMedia);

  return () => {
    video.removeEventListener('ended', onFinish);
    video.removeEventListener('timeupdate', onTimeUpdate);
    video.removeEventListener('seeking', onSeeking);
    video.removeEventListener('loadstart', onNewMedia);
    video.removeEventListener('durationchange', onNewMedia);
  };
}
