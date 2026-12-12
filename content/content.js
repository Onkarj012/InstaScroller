/**
 * Reels & Shorts AutoScroll — Content Script
 * Injected on *://*.instagram.com/*
 *
 * Handles:
 *  1. SPA navigation detection (MutationObserver + URL listeners)
 *  2. DOM-based mode detection (modal vs. vertical scroll vs. inactive)
 *  3. Vertical scroll mode (ArrowDown dispatch / scrollBy fallback)
 *  4. Modal chevron mode (click Next button inside role="dialog")
 *  5. Video tracking ("ended" + loop detection, MutationObserver for swaps)
 *  6. Cleanup / teardown
 *  7. Message passing to/from popup & background
 */

const browser = globalThis.browser ?? globalThis.chrome;

/* ═══════════════════════════════════════════════════════════════
   STATE
   ═══════════════════════════════════════════════════════════════ */

const state = {
  enabled: false,
  mode: 'inactive',        // 'vertical' | 'modal' | 'inactive'
  advanceMode: 'videoEnd', // 'videoEnd' | 'timer'
  delay: 30,               // seconds (5–120), only used in timer mode
  advanceTimer: null,       // setTimeout id for timed advance
  videoEndedHandler: null,  // current "ended" listener reference
  stopWatchingVideo: null,  // removes the watchVideoFinish listeners
  finishedWhileBlocked: false, // video finished while media enlarge blocked advance
  currentVideo: null,       // currently tracked <video> element
  containerObserver: null,  // MutationObserver for video element swaps
  spaObserver: null,        // MutationObserver for SPA navigation
  retryTimer: null,         // exponential backoff timer for video search
  detectionRetryTimer: null,// retry timer for re-running detection
  lastUrl: location.href,
  activeContainer: null,    // the scroll container currently in use
};

/* ═══════════════════════════════════════════════════════════════
   LOGGING (debug helper — disabled in production)
   ═══════════════════════════════════════════════════════════════ */

const DEBUG = false;
function log(...args) {
  if (DEBUG) console.log('[InstaAutoScroll]', ...args);
}

/* ═══════════════════════════════════════════════════════════════
   1. SPA NAVIGATION DETECTION
   ═══════════════════════════════════════════════════════════════
   Instagram is a single-page app. Navigation happens via
   history.pushState / replaceState without full page reloads.
   We intercept those plus popstate to detect URL changes,
   and also observe DOM mutations for modal open/close.
   ═══════════════════════════════════════════════════════════════ */

function initSPADetection() {
  // --- Intercept pushState / replaceState ---
  const origPush = history.pushState.bind(history);
  const origReplace = history.replaceState.bind(history);

  history.pushState = function (...args) {
    origPush(...args);
    onPossibleNavigation();
  };
  history.replaceState = function (...args) {
    origReplace(...args);
    onPossibleNavigation();
  };

  window.addEventListener('popstate', onPossibleNavigation);

  // --- MutationObserver on document.body for dialog / major DOM changes ---
  // WHY: Instagram adds/removes role="dialog" elements when opening/closing
  // modals. We also watch for large subtree changes in the main content area.
  state.spaObserver = new MutationObserver(onDOMMutation);
  state.spaObserver.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['role'],
  });
}

let detectDebounceTimer = null;

/**
 * Called on every DOM mutation. We debounce and only re-run detection
 * if we're currently inactive (to avoid disrupting an active mode
 * with every tiny DOM change Instagram makes).
 */
function onDOMMutation() {
  // If currently inactive or not yet enabled, re-check aggressively
  // because the DOM we're looking for may have just appeared
  if (state.mode === 'inactive' && state.enabled) {
    debouncedDetect();
  }
  // If already in a mode, only re-check on significant changes
  // (URL changes are handled separately by onPossibleNavigation)
}

function debouncedDetect() {
  clearTimeout(detectDebounceTimer);
  detectDebounceTimer = setTimeout(() => {
    runDetection();
  }, 400);
}

function onPossibleNavigation() {
  const newUrl = location.href;
  if (newUrl !== state.lastUrl) {
    state.lastUrl = newUrl;
    log('URL changed to', newUrl);
    // On URL change, always re-run detection regardless of current mode
    clearTimeout(detectDebounceTimer);
    detectDebounceTimer = setTimeout(() => {
      // Reset mode so runDetection re-activates even if the mode is unchanged
      // (Instagram changes the URL on every reel advance).
      teardown();
      updateMode('inactive');
      runDetection();
    }, 600);
  }
}

/* ═══════════════════════════════════════════════════════════════
   2. DOM MODE DETECTION
   ═══════════════════════════════════════════════════════════════
   Detection is DOM-first because the same URL (/reel/<ID>) can
   serve either vertical-scroll or modal-chevron UI depending
   on the navigation path.
   ═══════════════════════════════════════════════════════════════ */

/**
 * Detect Modal / Chevron mode.
 *
 * SELECTOR STRATEGY:
 *  1. Find element with role="dialog" — this is the modal overlay
 *     Instagram uses when opening a reel/post from a profile page.
 *  2. The dialog must contain a <video> element and be large enough
 *     to be a media viewer (not a confirmation/login dialog).
 *  3. Optionally look for "Next" / "Go Back" navigation buttons:
 *     a. Prefer [aria-label="Next"] — Instagram labels chevron buttons.
 *     b. Fallback: any <button> with <svg> on the right side of dialog.
 *  4. Navigation buttons are NOT required — Instagram's modal viewer
 *     also supports ArrowRight/ArrowLeft keyboard navigation, so we
 *     detect the modal even without visible chevron buttons.
 *
 * WHY these selectors:
 *  - role="dialog" is a WAI-ARIA landmark that Instagram uses on its
 *    modal overlays. It is semantic and unlikely to be removed.
 *  - <video> presence confirms this is a media viewer, not a text dialog.
 *  - We avoid class names entirely because Instagram obfuscates them
 *    (e.g. "x1n2onr6") and they change between deployments.
 *
 * @returns {{ dialog: Element, nextBtn: Element|null } | null}
 */
function detectModalMode() {
  // SELECTOR: role="dialog" — WAI-ARIA modal overlay
  const dialogs = document.querySelectorAll('[role="dialog"]');

  for (const dialog of dialogs) {
    // Skip tiny dialogs (e.g. confirmation modals) — we want the
    // full-screen or large overlay that contains reel content.
    if (dialog.offsetWidth < 300 || dialog.offsetHeight < 300) continue;

    // Must contain a video or a large photo to be a reel/post modal
    if (!dialog.querySelector('video') && !hasLargeImage(dialog)) continue;

    // SELECTOR: aria-label="Next" — the forward chevron button
    let nextBtn = dialog.querySelector('button[aria-label="Next"]');

    // Fallback: look for a <button> with an SVG child on the right side
    if (!nextBtn) {
      const buttons = dialog.querySelectorAll('button');
      for (const btn of buttons) {
        if (!btn.querySelector('svg')) continue;
        const rect = btn.getBoundingClientRect();
        const dialogRect = dialog.getBoundingClientRect();
        // Button is in the right third of the dialog
        if (rect.left > dialogRect.left + dialogRect.width * 0.6) {
          nextBtn = btn;
          break;
        }
      }
    }

    // A large dialog with a video is enough to confirm modal mode.
    // Navigation buttons are optional — ArrowRight/ArrowLeft keys
    // are the primary navigation method in Instagram's modal viewer.
    log('Detected MODAL mode', { hasNextBtn: !!nextBtn, dialogSize: `${dialog.offsetWidth}x${dialog.offsetHeight}` });
    return { dialog, nextBtn };
  }

  return null;
}

/**
 * True if the dialog shows a post-sized photo (not an avatar or icon).
 */
function hasLargeImage(dialog) {
  for (const img of dialog.querySelectorAll('img')) {
    const rect = img.getBoundingClientRect();
    if (rect.width >= 250 && rect.height >= 250) return true;
  }
  return false;
}

/**
 * Photo posts never "end", so they always advance on the timer.
 */
function usesTimer(container) {
  return state.advanceMode === 'timer' || !container.querySelector('video');
}

/**
 * Detect Vertical Scroll mode.
 *
 * SELECTOR STRATEGY (multi-pass, from most to least specific):
 *
 * Pass 1 — Look for a scrollable div ancestor of a <video> that
 *          contains ≥2 videos.
 * Pass 2 — Look for a scrollable div with ≥1 video where the
 *          URL suggests reels context (/reels/ or /reel/).
 * Pass 3 — Check if the page itself (documentElement) is scrollable
 *          and contains video(s) in a reels URL context.
 *
 * Instagram lazy-loads videos, so there may initially be only 1 video
 * in the DOM. We use URL hints (/reels/, /reel/) to lower our
 * confidence threshold in that case.
 *
 * WHY these selectors:
 *  - <video> is semantic HTML; Instagram renders reels as <video> tags.
 *  - Scrollable container detection is structural, not class-dependent.
 *  - URL hints are only used to LOWER thresholds, not as primary detection.
 *
 * @returns {{ container: Element } | null}
 */
function detectVerticalScrollMode() {
  const videos = document.querySelectorAll('video');
  if (videos.length === 0) return null;

  const isReelsUrl = /\/(reels?)\b/.test(location.pathname);
  log('Detecting vertical mode:', { videoCount: videos.length, isReelsUrl });

  // --- Pass 1: Find a scrollable ancestor div with multiple videos ---
  for (const video of videos) {
    let el = video.parentElement;
    while (el && el !== document.documentElement) {
      const isScrollable = el.scrollHeight > el.clientHeight + 50;
      if (isScrollable) {
        const containerVideos = el.querySelectorAll('video');
        if (containerVideos.length >= 2) {
          log('Pass 1: Found scroll container with', containerVideos.length, 'videos');
          return { container: el };
        }
      }
      el = el.parentElement;
    }
  }

  // --- Pass 2: Single video in scrollable div, but URL says reels ---
  if (isReelsUrl) {
    for (const video of videos) {
      let el = video.parentElement;
      while (el && el !== document.documentElement) {
        const isScrollable = el.scrollHeight > el.clientHeight + 50;
        if (isScrollable && el.querySelector('video')) {
          log('Pass 2: Found scroll container with reels URL hint');
          return { container: el };
        }
        el = el.parentElement;
      }
    }

    // --- Pass 3: Page-level scroll (documentElement or body) ---
    const docEl = document.documentElement;
    const scrollEl = document.scrollingElement || docEl;
    if (scrollEl.scrollHeight > scrollEl.clientHeight + 50) {
      log('Pass 3: Using document scrollingElement');
      return { container: scrollEl };
    }

    // --- Pass 4: Even if not scrollable yet (only 1 reel loaded),
    //     if we're on a reels URL with a video, assume vertical mode.
    //     Find the best container: walk up from the video until we
    //     find something large enough (roughly viewport size). ---
    if (videos.length >= 1) {
      const video = videos[0];
      let bestContainer = null;
      let el = video.parentElement;
      while (el && el !== document.documentElement) {
        // Look for a container that is roughly viewport-sized
        if (el.offsetHeight >= window.innerHeight * 0.5) {
          bestContainer = el;
        }
        el = el.parentElement;
      }
      if (bestContainer) {
        log('Pass 4: Using best-fit container from reels URL');
        return { container: bestContainer };
      }

      // Ultimate fallback: just use scrollingElement
      log('Pass 4 fallback: Using scrollingElement');
      return { container: scrollEl };
    }
  }

  return null;
}

/**
 * Run the full detection pipeline.
 * Step 1: Check for modal → Step 2: Check for vertical scroll → Step 3: inactive.
 */
function runDetection() {
  if (!state.enabled) {
    updateMode('inactive');
    return;
  }

  log('Running detection...');

  // Step 1 — Modal Overlay
  const modal = detectModalMode();
  if (modal) {
    if (state.mode !== 'modal') {
      teardown();
      updateMode('modal');
      activateModalMode(modal);
    }
    return;
  }

  // Step 2 — Vertical Scroll Container
  const vertical = detectVerticalScrollMode();
  if (vertical) {
    if (state.mode !== 'vertical') {
      teardown();
      updateMode('vertical');
      activateVerticalMode(vertical);
    }
    return;
  }

  // Step 3 — Fallback: nothing detected
  log('No reels detected');
  if (state.mode !== 'inactive') {
    teardown();
    updateMode('inactive');
  }

  // If on a reels URL but didn't detect anything, retry after a delay
  // because Instagram may still be loading content
  if (/\/(reels?)\b/.test(location.pathname)) {
    clearTimeout(state.detectionRetryTimer);
    state.detectionRetryTimer = setTimeout(() => {
      log('Retrying detection on reels URL...');
      runDetection();
    }, 2000);
  }
}

function updateMode(newMode) {
  state.mode = newMode;
  log('Mode updated to:', newMode);
  sendStatusToBackground();
}

/* ═══════════════════════════════════════════════════════════════
   3. VERTICAL SCROLL MODE
   ═══════════════════════════════════════════════════════════════ */

function activateVerticalMode(detection) {
  const { container } = detection;
  state.activeContainer = container;
  log('Activating vertical mode, advanceMode:', state.advanceMode);

  // Track current video
  trackVideoInContainer(container);

  // Only start the timer if in timer mode
  if (state.advanceMode === 'timer') {
    startAdvanceTimer(() => advanceVertical(container));
  }
  // In videoEnd mode, the ended listener on the video handles advancement

  // Watch for video element swaps in the container
  state.containerObserver = new MutationObserver(() => {
    trackVideoInContainer(container);
  });
  state.containerObserver.observe(container, {
    childList: true,
    subtree: true,
  });
}

/**
 * Advance to the next reel in vertical scroll mode.
 *
 * Strategy:
 *  1. Dispatch an "ArrowDown" KeyboardEvent on the scroll container.
 *     Instagram's own JS listens for arrow keys to navigate reels.
 *  2. Check if scrollTop actually changed after a short delay.
 *  3. If it didn't, fallback to scrollBy(0, viewportHeight).
 *  4. Check again. If still no change, give up (might be at the end).
 *  5. After successful scroll, re-track the new video element.
 */
function advanceVertical(container) {
  if (!state.enabled || state.mode !== 'vertical') return;

  // Don't advance while media enlarge is active
  if (window.__mediaEnlargeActive) {
    log('Skipping vertical advance (media enlarge active)');
    return;
  }

  log('Advancing vertical...');

  const beforeScroll = container.scrollTop;

  // Method 1: dispatch ArrowDown (Instagram listens at document level)
  const event = new KeyboardEvent('keydown', {
    key: 'ArrowDown',
    code: 'ArrowDown',
    keyCode: 40,
    which: 40,
    bubbles: true,
    cancelable: true,
  });
  // Dispatch once on the container; it bubbles to document, where
  // Instagram listens. Dispatching on both would advance twice.
  container.dispatchEvent(event);

  // Check after a short delay if scroll happened
  setTimeout(() => {
    if (container.scrollTop !== beforeScroll) {
      log('ArrowDown scroll succeeded');
      afterVerticalAdvance(container);
      return;
    }

    // Fallback: smooth scroll by one viewport height
    log('ArrowDown failed, trying scrollBy fallback');
    container.scrollBy({ top: window.innerHeight, behavior: 'smooth' });

    // Also try on window in case the container is documentElement
    if (container === document.documentElement || container === document.scrollingElement) {
      window.scrollBy({ top: window.innerHeight, behavior: 'smooth' });
    }

    setTimeout(() => {
      if (container.scrollTop !== beforeScroll) {
        log('ScrollBy fallback succeeded');
        afterVerticalAdvance(container);
      } else {
        log('Both scroll methods failed — might be at end');
        // Timer mode retries in case new content loads; videoEnd mode
        // retries when the current video finishes again.
        if (state.advanceMode === 'timer') {
          startAdvanceTimer(() => advanceVertical(container));
        }
      }
    }, 600);
  }, 400);
}

function afterVerticalAdvance(container) {
  // Re-track the video in the now-visible section
  setTimeout(() => {
    if (state.mode !== 'vertical') return;
    trackVideoInContainer(container);
    // Only restart timer in timer mode; in videoEnd mode,
    // the ended listener on the new video handles advancement
    if (state.advanceMode === 'timer') {
      startAdvanceTimer(() => advanceVertical(container));
    }
  }, 500);
}

/* ═══════════════════════════════════════════════════════════════
   4. MODAL CHEVRON MODE
   ═══════════════════════════════════════════════════════════════ */

function activateModalMode(detection) {
  const { dialog } = detection;
  log('Activating modal mode, advanceMode:', state.advanceMode);

  // Track current video inside the dialog
  trackVideoInContainer(dialog);

  // Timer mode, or a photo post that has no video to finish
  if (usesTimer(dialog)) {
    startAdvanceTimer(() => advanceModal());
  }
  // Otherwise the video finish listener handles advancement

  // Watch for content changes inside dialog (video swaps, etc.)
  state.containerObserver = new MutationObserver(() => {
    trackVideoInContainer(dialog);
  });
  state.containerObserver.observe(dialog, {
    childList: true,
    subtree: true,
  });
}

/**
 * Advance to the next reel in modal/chevron mode.
 *
 * Strategy:
 *  1. Primary: Dispatch ArrowRight keyboard event — Instagram's modal
 *     viewer navigates between reels/posts via left/right arrow keys.
 *  2. Fallback: If a "Next" chevron button exists, click it.
 *  3. After navigation, verify the video changed by checking if a new
 *     <video> element appeared. If not, we may be at the end.
 */
function advanceModal() {
  // 'end' is still the modal viewer; retry in case more posts loaded
  if (!state.enabled || (state.mode !== 'modal' && state.mode !== 'end')) return;

  // Don't advance while media enlarge is active
  if (window.__mediaEnlargeActive) {
    log('Skipping modal advance (media enlarge active)');
    return;
  }

  log('Advancing modal...');

  const modal = detectModalMode();
  if (!modal) {
    // Modal may have closed — re-run full detection
    debouncedDetect();
    return;
  }

  // Capture current video and URL to detect if navigation succeeded
  const videoBefore = modal.dialog.querySelector('video');
  const urlBefore = location.href;

  // Method 1: Dispatch ArrowRight on the dialog; it bubbles to document.
  // Instagram's modal viewer listens for ArrowRight/ArrowLeft
  // to navigate between reels/posts.
  const arrowEvent = new KeyboardEvent('keydown', {
    key: 'ArrowRight',
    code: 'ArrowRight',
    keyCode: 39,
    which: 39,
    bubbles: true,
    cancelable: true,
  });
  modal.dialog.dispatchEvent(arrowEvent);
  log('Dispatched ArrowRight');

  // Check after a delay if navigation happened
  setTimeout(() => {
    if (state.mode !== 'modal' && state.mode !== 'end') return;

    const newModal = detectModalMode();
    if (!newModal) {
      // Modal closed — re-detect
      debouncedDetect();
      return;
    }

    const videoAfter = newModal.dialog.querySelector('video');
    const videoChanged = videoAfter !== videoBefore ||
                         (videoAfter && videoBefore && videoAfter.currentSrc !== videoBefore.currentSrc);

    // Photo → photo navigation has no video to compare; the URL changes.
    if (videoChanged || location.href !== urlBefore) {
      log('ArrowRight navigation succeeded');
      if (state.mode === 'end') updateMode('modal');
      trackVideoInContainer(newModal.dialog);
      if (usesTimer(newModal.dialog)) {
        startAdvanceTimer(() => advanceModal());
      }
      return;
    }

    // ArrowRight didn't work — try clicking the Next button
    if (newModal.nextBtn) {
      log('ArrowRight failed, clicking Next button');
      newModal.nextBtn.click();

      setTimeout(() => {
        const afterClick = detectModalMode();
        if (afterClick) {
          if (state.mode === 'end') updateMode('modal');
          trackVideoInContainer(afterClick.dialog);
          if (usesTimer(afterClick.dialog)) {
            startAdvanceTimer(() => advanceModal());
          }
        } else {
          debouncedDetect();
        }
      }, 800);
      return;
    }

    // Neither method worked — might be at the end of the list.
    // Listeners stay attached, so the next finish (or timer) retries.
    log('No navigation occurred — end of list');
    updateMode('end');
    if (usesTimer(newModal.dialog)) {
      startAdvanceTimer(() => advanceModal());
    }
  }, 600);
}

/* ═══════════════════════════════════════════════════════════════
   5. VIDEO TRACKING
   ═══════════════════════════════════════════════════════════════
   Find the currently playing <video>, attach "ended" listener.
   Use MutationObserver to re-attach when video elements are
   swapped (Instagram lazy-loads videos).
   ═══════════════════════════════════════════════════════════════ */

/**
 * Find and track the active <video> inside a container.
 * Uses exponential backoff if the video isn't in the DOM yet
 * (Instagram may lazy-load it after navigation).
 *
 * @param {Element} container
 * @param {number} [attempt=0]
 */
function trackVideoInContainer(container, attempt = 0) {
  clearTimeout(state.retryTimer);

  // Find the most relevant video: prefer one that's playing or
  // visible in the viewport.
  const videos = container.querySelectorAll('video');
  let bestVideo = null;

  for (const video of videos) {
    const rect = video.getBoundingClientRect();
    const inViewport = rect.top >= -100 && rect.top < window.innerHeight * 0.7;
    if (inViewport) {
      bestVideo = video;
      break;
    }
  }

  // Fallback: just use the first video
  if (!bestVideo && videos.length > 0) {
    bestVideo = videos[0];
  }

  if (bestVideo) {
    attachVideoListener(bestVideo);
    return;
  }

  // Video not found — retry with exponential backoff
  // 50ms, 100ms, 200ms, 400ms, 800ms, 1600ms (max 6 attempts, ~2s total)
  if (attempt < 6) {
    const delay = 50 * Math.pow(2, attempt);
    state.retryTimer = setTimeout(() => {
      trackVideoInContainer(container, attempt + 1);
    }, delay);
  }
}

/**
 * Attach the "ended" listener to a video element.
 * Detaches from the previously tracked video first.
 */
function attachVideoListener(video) {
  // Skip if already tracking this exact video element
  if (state.currentVideo === video && state.videoEndedHandler) return;

  // Detach old listener
  detachVideoListener();

  state.currentVideo = video;
  log('Tracking video:', video.src || video.currentSrc || '(blob)');

  state.videoEndedHandler = () => {
    if (!state.enabled) return;

    // Don't advance if media enlarge lightbox or fullscreen is active
    if (window.__mediaEnlargeActive) {
      log('Video ended — deferring advance (media enlarge active)');
      state.finishedWhileBlocked = true;
      return;
    }

    log('Video ended — advancing');
    // Video ended — advance immediately (works in BOTH modes)
    // In timer mode, this fires before the timer if the video is short
    clearTimeout(state.advanceTimer);

    if (state.mode === 'vertical') {
      const container = state.activeContainer || findScrollContainer(video);
      if (container) advanceVertical(container);
    } else if (state.mode === 'modal' || state.mode === 'end') {
      advanceModal();
    }
  };

  // Handles both "ended" and looping reels (see videoFinish.js)
  state.stopWatchingVideo = watchVideoFinish(video, state.videoEndedHandler);
}

/* ── Re-arm auto-advance after Media Enlarge deactivates ─────── */

window.addEventListener('mediaEnlargeDeactivated', () => {
  if (!state.enabled || state.mode === 'inactive') return;

  log('Media enlarge deactivated — re-arming auto-advance');

  if (state.advanceMode === 'timer') {
    // Restart the timer so auto-advance resumes
    if (state.mode === 'vertical') {
      const container = state.activeContainer || findActiveVerticalContainer();
      if (container) startAdvanceTimer(() => advanceVertical(container));
    } else if (state.mode === 'modal' || state.mode === 'end') {
      startAdvanceTimer(() => advanceModal());
    }
  } else {
    // videoEnd mode: the current video may have finished while
    // we were blocked. If so, advance now.
    if (state.finishedWhileBlocked && state.currentVideo) {
      log('Video finished during enlarge — advancing now');
      state.finishedWhileBlocked = false;
      clearTimeout(state.advanceTimer);
      if (state.mode === 'vertical') {
        const container = state.activeContainer || findScrollContainer(state.currentVideo);
        if (container) advanceVertical(container);
      } else if (state.mode === 'modal' || state.mode === 'end') {
        advanceModal();
      }
    }
    // Otherwise, the finish listener is still attached and will fire naturally
  }
});

function detachVideoListener() {
  if (state.stopWatchingVideo) state.stopWatchingVideo();
  state.currentVideo = null;
  state.videoEndedHandler = null;
  state.stopWatchingVideo = null;
  state.finishedWhileBlocked = false;
}

/**
 * Walk up from a video element to find its scrollable container.
 * Used when we need to scroll after a video "ended" event.
 */
function findScrollContainer(video) {
  let el = video.parentElement;
  while (el && el !== document.documentElement) {
    if (el.scrollHeight > el.clientHeight + 50) {
      return el;
    }
    el = el.parentElement;
  }
  // Fallback to scrollingElement
  return document.scrollingElement || document.documentElement;
}

/* ═══════════════════════════════════════════════════════════════
   ADVANCE TIMER
   ═══════════════════════════════════════════════════════════════ */

function startAdvanceTimer(callback) {
  clearTimeout(state.advanceTimer);
  state.advanceTimer = setTimeout(callback, state.delay * 1000);
  log('Advance timer set for', state.delay, 'seconds');
}

/* ═══════════════════════════════════════════════════════════════
   6. CLEANUP / TEARDOWN
   ═══════════════════════════════════════════════════════════════
   Central function that clears all timers, observers, listeners.
   Called on: mode change, toggle OFF, navigating away.
   ═══════════════════════════════════════════════════════════════ */

function teardown() {
  clearTimeout(state.advanceTimer);
  state.advanceTimer = null;

  clearTimeout(state.retryTimer);
  state.retryTimer = null;

  clearTimeout(state.detectionRetryTimer);
  state.detectionRetryTimer = null;

  detachVideoListener();

  if (state.containerObserver) {
    state.containerObserver.disconnect();
    state.containerObserver = null;
  }

  state.activeContainer = null;
}

function fullTeardown() {
  teardown();

  if (state.spaObserver) {
    state.spaObserver.disconnect();
    state.spaObserver = null;
  }

  clearTimeout(detectDebounceTimer);
}

// Cleanup on page unload
window.addEventListener('beforeunload', fullTeardown);

/* ═══════════════════════════════════════════════════════════════
   7. MESSAGE PASSING
   ═══════════════════════════════════════════════════════════════ */

browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.type) {
    case 'getStatus':
      sendResponse({
        enabled: state.enabled,
        mode: state.mode,
        advanceMode: state.advanceMode,
        delay: state.delay,
      });
      return true;

    case 'toggle':
      // Also arrives via storage.onChanged; setEnabled ignores repeats
      setEnabled(message.enabled);
      sendResponse({ enabled: state.enabled, mode: state.mode });
      return true;

    case 'ping':
      sendResponse({ ok: true });
      return true;
  }
});

/* Settings changed in the popup reach every open tab through storage. */
browser.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.enabled) setEnabled(changes.enabled.newValue);
  if (changes.advanceMode || changes.delay) {
    applyAdvanceSettings({
      advanceMode: changes.advanceMode?.newValue,
      delay: changes.delay?.newValue,
    });
  }
});

function setEnabled(enabled) {
  if (enabled === state.enabled) return;
  state.enabled = enabled;
  log('Toggled:', state.enabled);
  if (state.enabled) {
    runDetection();
  } else {
    teardown();
    updateMode('inactive');
  }
}

function applyAdvanceSettings({ advanceMode, delay }) {
  if (advanceMode !== undefined) state.advanceMode = advanceMode;
  if (delay !== undefined) state.delay = delay;
  log('Settings updated:', { advanceMode: state.advanceMode, delay: state.delay });

  clearTimeout(state.advanceTimer);
  if (!state.enabled) return;

  // Restart the advance timer where the new settings call for one
  if (state.mode === 'vertical' && state.advanceMode === 'timer') {
    const container = state.activeContainer || findActiveVerticalContainer();
    if (container) startAdvanceTimer(() => advanceVertical(container));
  } else if (state.mode === 'modal' || state.mode === 'end') {
    const modal = detectModalMode();
    if (modal && usesTimer(modal.dialog)) startAdvanceTimer(() => advanceModal());
  }
}

/**
 * Find the currently active vertical scroll container.
 * Used when we need to restart the timer after settings change.
 */
function findActiveVerticalContainer() {
  const result = detectVerticalScrollMode();
  return result ? result.container : null;
}

/**
 * Send current status to the background script for badge updates.
 * Wrapped in try/catch because sendMessage throws if the background
 * service worker is not active or no listener is registered.
 */
function sendStatusToBackground() {
  try {
    browser.runtime.sendMessage({
      type: 'statusUpdate',
      enabled: state.enabled,
      mode: state.mode,
    }).then(() => {}).catch(() => {
      // Background may not be ready yet, ignore
    });
  } catch (e) {
    // Synchronous throw — ignore (happens in some Chrome versions)
  }
}

/* ═══════════════════════════════════════════════════════════════
   INITIALIZATION
   ═══════════════════════════════════════════════════════════════ */

async function init() {
  log('Initializing...');

  // Load settings from storage
  try {
    const data = await browser.storage.local.get({
      enabled: false,
      advanceMode: 'videoEnd',
      delay: 30,
    });
    state.enabled = data.enabled;
    state.advanceMode = data.advanceMode;
    state.delay = data.delay;
    log('Settings loaded:', data);
  } catch (e) {
    log('Failed to load settings, using defaults');
  }

  // Start SPA navigation detection
  initSPADetection();

  // Run initial detection with a delay to let Instagram finish rendering
  // Instagram is a heavy SPA; initial content may take a moment to be in the DOM
  setTimeout(() => runDetection(), 1000);

  // Also retry detection a second time after more time has passed,
  // in case Instagram was still loading
  setTimeout(() => {
    if (state.enabled && state.mode === 'inactive') {
      log('Retrying initial detection...');
      runDetection();
    }
  }, 3000);
}

init();
