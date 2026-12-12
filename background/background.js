/**
 * Reels & Shorts AutoScroll — Background Service Worker
 *
 * Responsibilities:
 *  1. Relay messages between popup and content script.
 *  2. Update the extension badge text based on the current mode.
 *  3. Handle extension install/update events.
 */

const browser = globalThis.browser ?? globalThis.chrome;

/* ── Badge Text ──────────────────────────────────────────────── */

const BADGE_TEXT = {
  vertical: '▶',
  modal: '▶',
  shorts: '▶',
  inactive: '',
  end: '■',
};

const BADGE_COLOR = {
  vertical: '#22c55e',
  modal: '#6366f1',
  shorts: '#ef4444',
  inactive: '#666666',
  end: '#f59e0b',
};

/* ── Message Handler ─────────────────────────────────────────── */

browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'statusUpdate') {
    // Update badge based on status from content script
    const tabId = sender.tab?.id;
    if (tabId) {
      updateBadge(tabId, message.mode, message.enabled);
    }
  }
  // Return false to indicate no async response
  return false;
});

/**
 * Update the extension action badge for a specific tab.
 */
function updateBadge(tabId, mode, enabled) {
  const text = enabled ? (BADGE_TEXT[mode] || '') : '';
  const color = BADGE_COLOR[mode] || BADGE_COLOR.inactive;

  browser.action.setBadgeText({ text, tabId }).catch(() => {});
  browser.action.setBadgeBackgroundColor({ color, tabId }).catch(() => {});
}

/* ── Install / Update ────────────────────────────────────────── */

browser.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    // Set default settings on first install
    browser.storage.local.set({
      enabled: false,
      advanceMode: 'videoEnd',
      delay: 30,
      mediaEnlargeEnabled: true,
      mediaEnlargeZoom: true,
    });
  }
});
