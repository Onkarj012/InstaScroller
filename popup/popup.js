/**
 * InstaAutoScroll — Popup Script
 *
 * Settings:
 *  - advanceMode: 'videoEnd' | 'timer'
 *  - delay: number of seconds for timer mode (5–120)
 *  - enabled: master on/off
 *  - mediaEnlargeEnabled: toggle media enlarge
 *  - mediaEnlargeZoom: scroll-to-zoom on/off
 */

const browser = globalThis.browser ?? globalThis.chrome;

/* ── DOM References ──────────────────────────────────────────── */

const toggleSwitch = document.getElementById('toggleSwitch');
const modeVideoEnd = document.getElementById('modeVideoEnd');
const modeTimer = document.getElementById('modeTimer');
const sliderGroup = document.getElementById('sliderGroup');
const delaySlider = document.getElementById('delaySlider');
const delayValue = document.getElementById('delayValue');
const statusDot = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');
const enlargeToggle = document.getElementById('enlargeToggle');
const zoomCheckbox = document.getElementById('zoomCheckbox');

/* ── Mode Labels ─────────────────────────────────────────────── */

const MODE_LABELS = {
  vertical: 'Reels Feed (vertical scroll)',
  modal: 'Profile Viewer (side navigation)',
  inactive: 'Inactive — no reels detected',
  end: 'End of list',
};

/* ── Initialize ──────────────────────────────────────────────── */

async function init() {
  const data = await browser.storage.local.get({
    enabled: false,
    advanceMode: 'videoEnd',
    delay: 30,
    mediaEnlargeEnabled: true,
    mediaEnlargeZoom: true,
  });

  toggleSwitch.checked = data.enabled;
  delaySlider.value = data.delay;
  delayValue.textContent = data.delay + 's';
  enlargeToggle.checked = data.mediaEnlargeEnabled;
  zoomCheckbox.checked = data.mediaEnlargeZoom;

  if (data.advanceMode === 'timer') {
    modeTimer.checked = true;
    sliderGroup.style.display = '';
  } else {
    modeVideoEnd.checked = true;
    sliderGroup.style.display = 'none';
  }

  // Get live status from content script
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      const response = await browser.tabs.sendMessage(tab.id, { type: 'getStatus' });
      if (response) {
        updateStatusUI(response.mode, response.enabled);
      }
    }
  } catch {
    updateStatusUI('inactive', data.enabled);
  }

  // Bind events
  toggleSwitch.addEventListener('change', onToggle);
  modeVideoEnd.addEventListener('change', onAdvanceModeChange);
  modeTimer.addEventListener('change', onAdvanceModeChange);
  delaySlider.addEventListener('input', onDelayInput);
  delaySlider.addEventListener('change', onDelayChange);
  enlargeToggle.addEventListener('change', onEnlargeToggle);
  zoomCheckbox.addEventListener('change', onZoomChange);
}

/* ── Event Handlers ──────────────────────────────────────────── */

async function onToggle() {
  const enabled = toggleSwitch.checked;
  await browser.storage.local.set({ enabled });

  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      const response = await browser.tabs.sendMessage(tab.id, { type: 'toggle', enabled });
      if (response) updateStatusUI(response.mode, response.enabled);
    }
  } catch {}
}

async function onAdvanceModeChange() {
  const advanceMode = modeTimer.checked ? 'timer' : 'videoEnd';
  sliderGroup.style.display = advanceMode === 'timer' ? '' : 'none';
  await browser.storage.local.set({ advanceMode });

  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      await browser.tabs.sendMessage(tab.id, { type: 'updateSettings', advanceMode });
    }
  } catch {}
}

function onDelayInput() {
  delayValue.textContent = delaySlider.value + 's';
}

async function onDelayChange() {
  const delay = parseInt(delaySlider.value, 10);
  await browser.storage.local.set({ delay });

  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      await browser.tabs.sendMessage(tab.id, { type: 'updateSettings', delay });
    }
  } catch {}
}

async function onEnlargeToggle() {
  const mediaEnlargeEnabled = enlargeToggle.checked;
  await browser.storage.local.set({ mediaEnlargeEnabled });

  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      await browser.tabs.sendMessage(tab.id, {
        type: 'updateMediaEnlargeSettings',
        mediaEnlargeEnabled,
      });
    }
  } catch {}
}

async function onZoomChange() {
  const mediaEnlargeZoom = zoomCheckbox.checked;
  await browser.storage.local.set({ mediaEnlargeZoom });

  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      await browser.tabs.sendMessage(tab.id, {
        type: 'updateMediaEnlargeSettings',
        mediaEnlargeZoom,
      });
    }
  } catch {}
}

/* ── Status UI ───────────────────────────────────────────────── */

function updateStatusUI(mode, enabled) {
  statusText.textContent = MODE_LABELS[mode] || MODE_LABELS.inactive;

  statusDot.className = 'status-dot';
  statusText.className = 'status-text';

  if (enabled && (mode === 'vertical' || mode === 'modal')) {
    statusDot.classList.add('active');
    statusText.classList.add('active');
  } else if (mode === 'end') {
    statusDot.classList.add('end');
  }
}

/* ── Listen for status updates from background ───────────────── */

browser.runtime.onMessage.addListener((message) => {
  if (message.type === 'statusUpdate') {
    updateStatusUI(message.mode, message.enabled);
  }
});

init();
