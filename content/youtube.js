/**
 * Reels & Shorts AutoScroll — YouTube Shorts content script
 * Injected on *://www.youtube.com/*
 *
 * Shorts has one layout: a vertical feed at /shorts/<id> with a single
 * active player. There is no modal mode to detect, so this script only:
 *  1. Tracks whether the page is a Short (YouTube is an SPA).
 *  2. Watches the active <video> for a finished play (see videoFinish.js).
 *  3. Advances with YouTube's "next" button, ArrowDown as fallback.
 */

const browser = globalThis.browser ?? globalThis.chrome;

const state = {
  enabled: false,
  mode: 'inactive',        // 'shorts' | 'inactive'
  advanceMode: 'videoEnd', // 'videoEnd' | 'timer'
  delay: 30,               // seconds, only used in timer mode
  currentPath: null,       // pathname of the Short being timed
  video: null,             // tracked <video>
  stopWatchingVideo: null, // removes the watchVideoFinish listeners
  advanceTimer: null,
  syncTimer: null,
};

const DEBUG = false;
function log(...args) {
  if (DEBUG) console.log('[ShortsAutoScroll]', ...args);
}

/* ── Page state ──────────────────────────────────────────────── */

function isShortsPage() {
  return location.pathname.startsWith('/shorts/');
}

/**
 * The active Short's video. YouTube keeps one shared player that moves
 * between reel renderers, so the element is often reused across Shorts.
 */
function findActiveVideo() {
  return document.querySelector('ytd-reel-video-renderer[is-active] video')
    || document.querySelector('#shorts-player video');
}

/**
 * Bring tracking in line with the page. Runs on YouTube navigation
 * events and on a 1s poll, since YouTube swaps players without a
 * reliable event for every case.
 */
function sync() {
  const active = state.enabled && isShortsPage();
  const mode = active ? 'shorts' : 'inactive';
  if (mode !== state.mode) {
    state.mode = mode;
    log('Mode:', mode);
    sendStatusToBackground();
  }

  if (!active) {
    stopTracking();
    return;
  }

  // A new Short restarts the timer, however we got here
  if (location.pathname !== state.currentPath) {
    state.currentPath = location.pathname;
    restartTimer();
  }

  const video = findActiveVideo();
  if (video && video !== state.video) watchVideo(video);
}

function watchVideo(video) {
  unwatchVideo();
  state.video = video;
  state.stopWatchingVideo = watchVideoFinish(video, () => {
    if (state.mode !== 'shorts') return;
    log('Short finished — advancing');
    advance();
  });
}

function unwatchVideo() {
  if (state.stopWatchingVideo) state.stopWatchingVideo();
  state.stopWatchingVideo = null;
  state.video = null;
}

function stopTracking() {
  clearTimeout(state.advanceTimer);
  state.advanceTimer = null;
  state.currentPath = null;
  unwatchVideo();
}

/* ── Advancing ───────────────────────────────────────────────── */

function restartTimer() {
  clearTimeout(state.advanceTimer);
  state.advanceTimer = null;
  if (state.advanceMode !== 'timer') return;
  state.advanceTimer = setTimeout(advance, state.delay * 1000);
}

function advance() {
  if (state.mode !== 'shorts') return;

  // SELECTOR: #navigation-button-down — YouTube's "next Short" button.
  // The aria-label fallback is English-only.
  const next = document.querySelector('#navigation-button-down button')
    || document.querySelector('button[aria-label="Next video"]');

  if (next && !next.disabled) {
    log('Clicking next button');
    next.click();
  } else {
    // Shorts also navigates on ArrowDown at the document level
    log('No next button — dispatching ArrowDown');
    document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      code: 'ArrowDown',
      keyCode: 40,
      which: 40,
      bubbles: true,
      cancelable: true,
    }));
  }

  // A successful advance changes the URL and sync() restarts the timer.
  // Restart here too so timer mode retries if it didn't move.
  restartTimer();
}

/* ── Settings & messaging ────────────────────────────────────── */

function setEnabled(enabled) {
  if (enabled === state.enabled) return;
  state.enabled = enabled;
  log('Toggled:', enabled);
  if (enabled) {
    startSyncLoop();
  } else {
    stopSyncLoop();
  }
  sync();
}

function startSyncLoop() {
  if (!state.syncTimer) state.syncTimer = setInterval(sync, 1000);
}

function stopSyncLoop() {
  clearInterval(state.syncTimer);
  state.syncTimer = null;
}

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.advanceMode) state.advanceMode = changes.advanceMode.newValue;
  if (changes.delay) state.delay = changes.delay.newValue;
  if (changes.enabled) setEnabled(changes.enabled.newValue);
  if ((changes.advanceMode || changes.delay) && state.mode === 'shorts') {
    restartTimer();
  }
});

browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.type) {
    case 'getStatus':
      sendResponse({ enabled: state.enabled, mode: state.mode });
      return true;

    case 'toggle':
      // Also arrives via storage.onChanged; setEnabled ignores repeats
      setEnabled(message.enabled);
      sendResponse({ enabled: state.enabled, mode: state.mode });
      return true;
  }
});

function sendStatusToBackground() {
  try {
    browser.runtime.sendMessage({
      type: 'statusUpdate',
      enabled: state.enabled,
      mode: state.mode,
    }).catch(() => {});
  } catch {
    // Extension context gone (e.g. after an update); nothing to report to
  }
}

/* ── Init ────────────────────────────────────────────────────── */

async function init() {
  try {
    const data = await browser.storage.local.get({
      enabled: false,
      advanceMode: 'videoEnd',
      delay: 30,
    });
    state.advanceMode = data.advanceMode;
    state.delay = data.delay;
    setEnabled(data.enabled);
  } catch {
    log('Failed to load settings, using defaults');
  }

  // YouTube fires this after every in-app navigation, including Short → Short
  document.addEventListener('yt-navigate-finish', sync);
}

init();
