/**
 * InstaAutoScroll — Media Enlarge (Lightbox Overlay)
 * Injected on *://*.instagram.com/*
 *
 * Video "Theater Mode":
 *   Draws the original video's frames onto a <canvas> in our overlay
 *   using requestAnimationFrame + drawImage(). The original <video>
 *   element is NEVER modified, so auto-scroll works perfectly.
 *   Audio comes from the original video playing underneath.
 *
 * Images/Carousels:
 *   Copies the image src into a new <img> in the overlay with
 *   scroll-zoom (1×–5×) + click-drag pan.
 *
 * Triggers:  Press "E" or double-click media in a modal.
 */

const browserAPI = globalThis.browser ?? globalThis.chrome;

/* ═══════════════════════════════════════════════════════════════
   STATE
   ═══════════════════════════════════════════════════════════════ */

const enlargeState = {
  enabled: true,
  zoomEnabled: true,
  lightboxOpen: false,
  lightboxEl: null,
  lightboxType: null,     // 'video' | 'image' | 'carousel'
  // Carousel
  carouselItems: [],
  carouselIndex: 0,
  // Zoom / Pan (images)
  zoomLevel: 1,
  panX: 0,
  panY: 0,
  isPanning: false,
  panStartX: 0,
  panStartY: 0,
  panStartPanX: 0,
  panStartPanY: 0,
  // Saved body overflow
  savedOverflow: '',
  // Theater mode
  dialogObserver: null,
  _theaterPollTimer: null,
  currentVideoElement: null,   // the original <video> we're mirroring
  _canvasRAF: null,            // requestAnimationFrame ID
};

const ENLARGE_DEBUG = true;
function enlargeLog(...args) {
  if (ENLARGE_DEBUG) console.log('[MediaEnlarge]', ...args);
}

/* ═══════════════════════════════════════════════════════════════
   SETTINGS
   ═══════════════════════════════════════════════════════════════ */

async function loadEnlargeSettings() {
  try {
    const data = await browserAPI.storage.local.get({
      mediaEnlargeEnabled: true,
      mediaEnlargeZoom: true,
    });
    enlargeState.enabled = data.mediaEnlargeEnabled;
    enlargeState.zoomEnabled = data.mediaEnlargeZoom;
    enlargeLog('Settings loaded:', data);
  } catch (e) {
    enlargeLog('Failed to load settings, using defaults');
  }
}

browserAPI.runtime.onMessage.addListener((message) => {
  if (message.type === 'updateMediaEnlargeSettings') {
    if (message.mediaEnlargeEnabled !== undefined) {
      enlargeState.enabled = message.mediaEnlargeEnabled;
    }
    if (message.mediaEnlargeZoom !== undefined) {
      enlargeState.zoomEnabled = message.mediaEnlargeZoom;
    }
    enlargeLog('Settings updated:', {
      enabled: enlargeState.enabled,
      zoom: enlargeState.zoomEnabled,
    });
  }
});

/* ═══════════════════════════════════════════════════════════════
   MEDIA EXTRACTION
   ═══════════════════════════════════════════════════════════════ */

function findMediaDialog() {
  const dialogs = document.querySelectorAll('[role="dialog"]');
  for (const dialog of dialogs) {
    if (dialog.offsetWidth < 300 || dialog.offsetHeight < 300) continue;
    const hasVideo = dialog.querySelector('video');
    const hasLargeImg = Array.from(dialog.querySelectorAll('img')).some(isContentImage);
    if (hasVideo || hasLargeImg) return dialog;
  }
  return null;
}

function isContentImage(img) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (w < 300 || h < 200) return false;
  const rect = img.getBoundingClientRect();
  if (rect.width < 150 || rect.height < 150) return false;
  const alt = (img.alt || '').toLowerCase();
  if (alt.includes('profile') && alt.includes('photo')) return false;
  return true;
}

function extractMediaFromDialog(dialog) {
  const items = [];
  const carouselItems = detectCarouselItems(dialog);
  if (carouselItems.length > 1) {
    enlargeLog('Carousel detected with', carouselItems.length, 'items');
    return carouselItems;
  }
  const video = dialog.querySelector('video');
  if (video) {
    items.push({ type: 'video', element: video, src: video.currentSrc || video.src });
    return items;
  }
  const images = Array.from(dialog.querySelectorAll('img')).filter(isContentImage);
  if (images.length > 0) {
    images.sort((a, b) => {
      const aArea = a.getBoundingClientRect().width * a.getBoundingClientRect().height;
      const bArea = b.getBoundingClientRect().width * b.getBoundingClientRect().height;
      return bArea - aArea;
    });
    const img = images[0];
    items.push({ type: 'image', element: img, src: img.src, srcset: img.srcset || null });
  }
  return items;
}

function detectCarouselItems(dialog) {
  const items = [];
  const allElements = dialog.querySelectorAll('*');
  let carouselContainer = null;
  for (const el of allElements) {
    const style = getComputedStyle(el);
    if (style.overflow !== 'hidden' && style.overflowX !== 'hidden') continue;
    const mediaEls = el.querySelectorAll('img, video');
    const contentMedia = Array.from(mediaEls).filter((m) =>
      m.tagName === 'VIDEO' ? true : isContentImage(m)
    );
    if (contentMedia.length > 1) { carouselContainer = el; break; }
  }
  if (!carouselContainer) return items;
  const mediaEls = carouselContainer.querySelectorAll('img, video');
  const seen = new Set();
  for (const m of mediaEls) {
    if (m.tagName === 'VIDEO') {
      if (seen.has(m.currentSrc || m.src)) continue;
      seen.add(m.currentSrc || m.src);
      items.push({ type: 'video', element: m, src: m.currentSrc || m.src });
    } else if (isContentImage(m)) {
      if (seen.has(m.src)) continue;
      seen.add(m.src);
      items.push({ type: 'image', element: m, src: m.src, srcset: m.srcset || null });
    }
  }
  return items;
}

function getCurrentCarouselIndex(items) {
  let bestIdx = 0, bestVis = -Infinity;
  for (let i = 0; i < items.length; i++) {
    const rect = items[i].element.getBoundingClientRect();
    const vis = Math.max(0, Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0));
    if (vis > bestVis) { bestVis = vis; bestIdx = i; }
  }
  return bestIdx;
}

/* ═══════════════════════════════════════════════════════════════
   LIGHTBOX OVERLAY
   ═══════════════════════════════════════════════════════════════ */

function openLightbox() {
  if (enlargeState.lightboxOpen) return;

  const dialog = findMediaDialog();
  if (!dialog) { enlargeLog('No media dialog found'); return; }

  const items = extractMediaFromDialog(dialog);
  if (items.length === 0) { enlargeLog('No media found in dialog'); return; }

  enlargeState.carouselItems = items;
  enlargeState.lightboxType = items.length > 1 ? 'carousel' : items[0].type;
  enlargeState.carouselIndex = items.length > 1 ? getCurrentCarouselIndex(items) : 0;

  // Lock body scroll
  enlargeState.savedOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';

  // Dark backdrop
  const overlay = document.createElement('div');
  overlay.id = '__mediaEnlarge_overlay';
  overlay.style.cssText = `
    position: fixed; inset: 0; z-index: 999999;
    background: rgba(0, 0, 0, 0.95);
    display: flex; align-items: center; justify-content: center;
    cursor: default; opacity: 0; transition: opacity 0.2s ease;
  `;

  // Close button
  const closeBtn = document.createElement('button');
  closeBtn.innerHTML = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
  closeBtn.style.cssText = `
    position: absolute; top: 20px; right: 20px; z-index: 10;
    background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.15);
    border-radius: 50%; width: 44px; height: 44px;
    display: flex; align-items: center; justify-content: center;
    cursor: pointer; color: #fff; transition: background 0.2s ease;
    backdrop-filter: blur(8px);
  `;
  closeBtn.addEventListener('mouseenter', () => closeBtn.style.background = 'rgba(255,255,255,0.2)');
  closeBtn.addEventListener('mouseleave', () => closeBtn.style.background = 'rgba(255,255,255,0.1)');
  closeBtn.addEventListener('click', (e) => { e.stopPropagation(); closeLightbox(); });
  overlay.appendChild(closeBtn);

  // Hint
  const hint = document.createElement('div');
  hint.style.cssText = `
    position: absolute; bottom: 16px; left: 20px; z-index: 10;
    font-size: 12px; color: rgba(255,255,255,0.35);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    pointer-events: none; letter-spacing: 0.3px;
  `;
  hint.textContent = enlargeState.lightboxType === 'video'
    ? 'Theater mode · Press E or Esc to close'
    : 'Press E or Esc to close';
  overlay.appendChild(hint);

  // Media container (used by all types)
  const mediaContainer = document.createElement('div');
  mediaContainer.id = '__mediaEnlarge_mediaContainer';
  mediaContainer.style.cssText = `
    display: flex; align-items: center; justify-content: center;
    max-width: 95vw; max-height: 95vh; position: relative;
  `;
  overlay.appendChild(mediaContainer);

  // Backdrop click to close
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeLightbox(); });
  overlay.addEventListener('dblclick', (e) => e.stopPropagation());

  document.body.appendChild(overlay);
  enlargeState.lightboxEl = overlay;
  enlargeState.lightboxOpen = true;

  // For images/carousels: block auto-scroll. For videos: DON'T block.
  if (enlargeState.lightboxType !== 'video') {
    window.__mediaEnlargeActive = true;
  }

  requestAnimationFrame(() => overlay.style.opacity = '1');

  // Render content
  renderCurrentMedia();

  if (items.length > 1) addCarouselControls(overlay);

  // Theater mode: watch for auto-scroll changing the video
  if (enlargeState.lightboxType === 'video') {
    startTheaterModeWatcher(dialog);
  }

  enlargeLog('Lightbox opened, type:', enlargeState.lightboxType);
}

function closeLightbox() {
  if (!enlargeState.lightboxOpen) return;

  // Stop canvas rendering loop
  stopCanvasLoop();

  // Stop theater mode watcher
  stopTheaterModeWatcher();

  const overlay = enlargeState.lightboxEl;
  if (overlay) {
    overlay.style.opacity = '0';
    setTimeout(() => overlay.remove(), 200);
  }

  // Clean up pan listeners
  document.removeEventListener('mousemove', handlePanMove);
  document.removeEventListener('mouseup', handlePanEnd);

  // Restore body scroll
  document.body.style.overflow = enlargeState.savedOverflow;

  const wasBlocking = window.__mediaEnlargeActive;
  enlargeState.lightboxOpen = false;
  enlargeState.lightboxEl = null;
  enlargeState.lightboxType = null;
  enlargeState.carouselItems = [];
  enlargeState.carouselIndex = 0;
  enlargeState.currentVideoElement = null;
  window.__mediaEnlargeActive = false;
  resetZoomState();

  if (wasBlocking) {
    window.dispatchEvent(new Event('mediaEnlargeDeactivated'));
  }

  enlargeLog('Lightbox closed');
}

/* ═══════════════════════════════════════════════════════════════
   THEATER MODE — Watch for video swaps + detect loops
   ═══════════════════════════════════════════════════════════════
   1. MutationObserver + polling detects when auto-scroll swaps
      the video element in the dialog → re-create canvas.
   2. Loop detection: Instagram reel videos have the `loop`
      attribute, so the `ended` event never fires. We detect
      loops via `timeupdate` (currentTime drops to near 0)
      and dispatch ArrowRight to advance, like the auto-scroller.
   ═══════════════════════════════════════════════════════════════ */

function startTheaterModeWatcher(dialog) {
  stopTheaterModeWatcher();

  enlargeState.dialogObserver = new MutationObserver(() => checkForVideoChange());

  const observeTarget = dialog.parentElement || document.body;
  enlargeState.dialogObserver.observe(observeTarget, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['src'],
  });

  enlargeState._theaterPollTimer = setInterval(checkForVideoChange, 500);

  // Start loop detection on the current video
  attachLoopDetector(enlargeState.currentVideoElement);

  enlargeLog('Theater mode watcher started');
}

function stopTheaterModeWatcher() {
  if (enlargeState.dialogObserver) {
    enlargeState.dialogObserver.disconnect();
    enlargeState.dialogObserver = null;
  }
  if (enlargeState._theaterPollTimer) {
    clearInterval(enlargeState._theaterPollTimer);
    enlargeState._theaterPollTimer = null;
  }
  detachLoopDetector();
}

/**
 * Attach a `timeupdate` listener that detects when a looping video
 * restarts. When a loop is detected, dispatch ArrowRight to advance.
 */
function attachLoopDetector(video) {
  detachLoopDetector();
  if (!video) return;

  let lastTime = video.currentTime;
  let hasPlayedPastHalf = false;

  enlargeState._loopHandler = () => {
    const ct = video.currentTime;
    const dur = video.duration;

    // Track if the video has played past the halfway point
    // (prevents false triggers on seek)
    if (dur > 0 && ct > dur * 0.5) {
      hasPlayedPastHalf = true;
    }

    // Detect loop: time drops back to near start after playing past halfway
    if (hasPlayedPastHalf && ct < 1 && lastTime > dur - 1) {
      enlargeLog('Loop detected — advancing to next reel');
      hasPlayedPastHalf = false;

      // Set transitioning flag — Instagram briefly removes the dialog
      // during reel transitions, so don't close the lightbox
      enlargeState._transitioning = true;
      setTimeout(() => { enlargeState._transitioning = false; }, 2000);

      // Dispatch ArrowRight to advance the modal (same as auto-scroller)
      const arrowEvent = new KeyboardEvent('keydown', {
        key: 'ArrowRight',
        code: 'ArrowRight',
        keyCode: 39,
        which: 39,
        bubbles: true,
        cancelable: true,
      });
      document.dispatchEvent(arrowEvent);
    }

    lastTime = ct;
  };

  enlargeState._loopVideo = video;
  video.addEventListener('timeupdate', enlargeState._loopHandler);
  enlargeLog('Loop detector attached to video');
}

function detachLoopDetector() {
  if (enlargeState._loopVideo && enlargeState._loopHandler) {
    enlargeState._loopVideo.removeEventListener('timeupdate', enlargeState._loopHandler);
  }
  enlargeState._loopVideo = null;
  enlargeState._loopHandler = null;
}

function checkForVideoChange() {
  if (!enlargeState.lightboxOpen || enlargeState.lightboxType !== 'video') return;

  const dialog = findMediaDialog();
  if (!dialog) {
    // During reel transitions, the dialog briefly disappears.
    // Don't close the lightbox if we just advanced.
    if (enlargeState._transitioning) {
      enlargeLog('Dialog missing during transition — waiting...');
      return;
    }
    enlargeLog('Modal disappeared — closing lightbox');
    closeLightbox();
    return;
  }

  const video = dialog.querySelector('video');
  if (!video) return;

  // Detect if the video element changed (Instagram replaced it)
  if (video !== enlargeState.currentVideoElement) {
    enlargeLog('New video detected — swapping canvas source');
    enlargeState.currentVideoElement = video;
    enlargeState.carouselItems = [{ type: 'video', element: video, src: video.currentSrc || video.src }];
    enlargeState.carouselIndex = 0;
    renderCurrentMedia();
    // Re-attach loop detector for the new video
    attachLoopDetector(video);
  }
}

/* ═══════════════════════════════════════════════════════════════
   RENDERING
   ═══════════════════════════════════════════════════════════════ */

function renderCurrentMedia() {
  const container = document.getElementById('__mediaEnlarge_mediaContainer');
  if (!container) return;

  stopCanvasLoop();
  container.innerHTML = '';
  resetZoomState();

  const item = enlargeState.carouselItems[enlargeState.carouselIndex];
  if (!item) return;

  if (item.type === 'image') {
    renderImage(container, item);
  } else if (item.type === 'video') {
    renderVideoCanvas(container, item);
  }

  updateCarouselIndicator();
}

/**
 * Render a video by drawing its frames onto a <canvas>.
 *
 * Why canvas?
 *  - The original video uses blob: URLs (MediaSource API) that can't
 *    be copied to a new <video> element.
 *  - captureStream() fails with cross-origin CORS restrictions.
 *  - Moving/reparenting the element breaks auto-scroll detection.
 *  - In-place CSS elevation fails due to ancestor transforms.
 *
 * Canvas drawImage() works with ANY video source and the original
 * element stays completely untouched. Audio comes from the original
 * video playing underneath the overlay.
 */
function renderVideoCanvas(container, item) {
  const origVideo = item.element;
  enlargeState.currentVideoElement = origVideo;

  const canvas = document.createElement('canvas');
  canvas.style.cssText = `
    max-width: 95vw;
    max-height: 95vh;
    width: 100%;
    height: auto;
    object-fit: contain;
    border-radius: 4px;
    display: block;
  `;

  // Click canvas to play/pause the original video
  canvas.style.cursor = 'pointer';
  canvas.addEventListener('click', (e) => {
    e.stopPropagation();
    if (origVideo.paused) {
      origVideo.play().catch(() => {});
    } else {
      origVideo.pause();
    }
  });

  const ctx = canvas.getContext('2d');

  function updateSize() {
    const vw = origVideo.videoWidth || 640;
    const vh = origVideo.videoHeight || 640;
    canvas.width = vw;
    canvas.height = vh;
  }

  function drawLoop() {
    if (!enlargeState.lightboxOpen) return;

    try {
      // Only draw if video has dimensions and is playing
      if (origVideo.videoWidth > 0 && origVideo.readyState >= 2) {
        // Update size if video dimensions changed
        if (canvas.width !== origVideo.videoWidth || canvas.height !== origVideo.videoHeight) {
          updateSize();
        }
        ctx.drawImage(origVideo, 0, 0, canvas.width, canvas.height);
      }
    } catch (e) {
      // SecurityError from cross-origin tainted canvas is for
      // reading pixels, not drawing. drawImage itself should work.
      enlargeLog('drawImage error:', e.message);
    }

    enlargeState._canvasRAF = requestAnimationFrame(drawLoop);
  }

  // Initialize canvas size
  if (origVideo.videoWidth > 0) {
    updateSize();
  } else {
    // Video metadata not loaded yet — use a reasonable default
    canvas.width = 640;
    canvas.height = 640;
    origVideo.addEventListener('loadedmetadata', updateSize, { once: true });
  }

  container.appendChild(canvas);

  // Start the draw loop
  enlargeState._canvasRAF = requestAnimationFrame(drawLoop);
  enlargeLog('Canvas rendering started for video');
}

function stopCanvasLoop() {
  if (enlargeState._canvasRAF) {
    cancelAnimationFrame(enlargeState._canvasRAF);
    enlargeState._canvasRAF = null;
  }
}

function renderImage(container, item) {
  const img = document.createElement('img');
  img.src = item.src;
  if (item.srcset) img.srcset = item.srcset;
  img.alt = 'Enlarged media';
  img.draggable = false;
  img.style.cssText = `
    max-width: 95vw; max-height: 95vh; object-fit: contain;
    border-radius: 4px; user-select: none;
    transition: transform 0.15s ease; cursor: default; will-change: transform;
  `;
  img.addEventListener('wheel', handleImageZoom, { passive: false });
  img.addEventListener('mousedown', handlePanStart);
  document.addEventListener('mousemove', handlePanMove);
  document.addEventListener('mouseup', handlePanEnd);
  container.appendChild(img);
}

/* ═══════════════════════════════════════════════════════════════
   ZOOM & PAN (Images only)
   ═══════════════════════════════════════════════════════════════ */

function resetZoomState() {
  enlargeState.zoomLevel = 1;
  enlargeState.panX = 0;
  enlargeState.panY = 0;
  enlargeState.isPanning = false;
}

function handleImageZoom(e) {
  if (!enlargeState.zoomEnabled) return;
  e.preventDefault();
  e.stopPropagation();
  const img = e.target;
  const rect = img.getBoundingClientRect();
  const cursorX = e.clientX - rect.left - rect.width / 2;
  const cursorY = e.clientY - rect.top - rect.height / 2;
  const prevZoom = enlargeState.zoomLevel;
  const delta = e.deltaY > 0 ? -0.25 : 0.25;
  const newZoom = Math.max(1, Math.min(5, prevZoom + delta));
  if (newZoom === prevZoom) return;
  if (newZoom > 1) {
    const sf = newZoom / prevZoom;
    enlargeState.panX = cursorX - sf * (cursorX - enlargeState.panX);
    enlargeState.panY = cursorY - sf * (cursorY - enlargeState.panY);
  } else {
    enlargeState.panX = 0;
    enlargeState.panY = 0;
  }
  enlargeState.zoomLevel = newZoom;
  applyTransform(img);
}

function handlePanStart(e) {
  if (enlargeState.zoomLevel <= 1) return;
  e.preventDefault();
  enlargeState.isPanning = true;
  enlargeState.panStartX = e.clientX;
  enlargeState.panStartY = e.clientY;
  enlargeState.panStartPanX = enlargeState.panX;
  enlargeState.panStartPanY = enlargeState.panY;
  e.target.style.cursor = 'grabbing';
}

function handlePanMove(e) {
  if (!enlargeState.isPanning) return;
  enlargeState.panX = enlargeState.panStartPanX + (e.clientX - enlargeState.panStartX);
  enlargeState.panY = enlargeState.panStartPanY + (e.clientY - enlargeState.panStartY);
  const img = document.querySelector('#__mediaEnlarge_mediaContainer img');
  if (img) applyTransform(img);
}

function handlePanEnd() {
  if (!enlargeState.isPanning) return;
  enlargeState.isPanning = false;
  const img = document.querySelector('#__mediaEnlarge_mediaContainer img');
  if (img) img.style.cursor = enlargeState.zoomLevel > 1 ? 'grab' : 'default';
}

function applyTransform(img) {
  const { zoomLevel, panX, panY } = enlargeState;
  img.style.transform = `translate(${panX}px, ${panY}px) scale(${zoomLevel})`;
  img.style.cursor = zoomLevel > 1 ? 'grab' : 'default';
  img.style.transition = enlargeState.isPanning ? 'none' : 'transform 0.15s ease';
}

/* ═══════════════════════════════════════════════════════════════
   CAROUSEL CONTROLS
   ═══════════════════════════════════════════════════════════════ */

function addCarouselControls(overlay) {
  const count = enlargeState.carouselItems.length;
  if (count <= 1) return;

  const leftArrow = createArrowButton('left');
  leftArrow.addEventListener('click', (e) => { e.stopPropagation(); navigateCarousel(-1); });
  overlay.appendChild(leftArrow);

  const rightArrow = createArrowButton('right');
  rightArrow.addEventListener('click', (e) => { e.stopPropagation(); navigateCarousel(1); });
  overlay.appendChild(rightArrow);

  const indicator = document.createElement('div');
  indicator.id = '__mediaEnlarge_indicator';
  indicator.style.cssText = `
    position: absolute; bottom: 20px; left: 50%; transform: translateX(-50%);
    z-index: 10; display: flex; align-items: center; gap: 6px;
    padding: 6px 14px; background: rgba(0,0,0,0.6); backdrop-filter: blur(8px);
    border-radius: 20px; border: 1px solid rgba(255,255,255,0.1);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  `;
  overlay.appendChild(indicator);
  updateCarouselIndicator();
}

function createArrowButton(direction) {
  const btn = document.createElement('button');
  const isLeft = direction === 'left';
  btn.innerHTML = isLeft
    ? `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>`
    : `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 6 15 12 9 18"/></svg>`;
  btn.style.cssText = `
    position: absolute; top: 50%;
    ${isLeft ? 'left: 16px' : 'right: 16px'};
    transform: translateY(-50%); z-index: 10;
    background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.15);
    border-radius: 50%; width: 44px; height: 44px;
    display: flex; align-items: center; justify-content: center;
    cursor: pointer; color: #fff; transition: background 0.2s ease;
    backdrop-filter: blur(8px);
  `;
  btn.addEventListener('mouseenter', () => btn.style.background = 'rgba(255,255,255,0.2)');
  btn.addEventListener('mouseleave', () => btn.style.background = 'rgba(255,255,255,0.1)');
  return btn;
}

function navigateCarousel(delta) {
  const count = enlargeState.carouselItems.length;
  if (count <= 1) return;
  const newIdx = enlargeState.carouselIndex + delta;
  if (newIdx < 0 || newIdx >= count) return;
  enlargeState.carouselIndex = newIdx;
  renderCurrentMedia();
}

function updateCarouselIndicator() {
  const indicator = document.getElementById('__mediaEnlarge_indicator');
  if (!indicator) return;
  const count = enlargeState.carouselItems.length;
  const curr = enlargeState.carouselIndex;
  indicator.innerHTML = '';
  for (let i = 0; i < count; i++) {
    const dot = document.createElement('span');
    const active = i === curr;
    dot.style.cssText = `
      width: ${active ? '8px' : '6px'}; height: ${active ? '8px' : '6px'};
      border-radius: 50%; background: ${active ? '#fff' : 'rgba(255,255,255,0.35)'};
      transition: all 0.2s ease; display: block;
    `;
    indicator.appendChild(dot);
  }
  const counter = document.createElement('span');
  counter.style.cssText = `
    font-size: 12px; color: rgba(255,255,255,0.6);
    margin-left: 6px; font-variant-numeric: tabular-nums;
  `;
  counter.textContent = `${curr + 1} / ${count}`;
  indicator.appendChild(counter);
}

/* ═══════════════════════════════════════════════════════════════
   TRIGGERS — Keyboard & Double-click
   ═══════════════════════════════════════════════════════════════ */

document.addEventListener('keydown', (e) => {
  if (!enlargeState.enabled) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable) return;

  if (e.key === 'Escape') {
    if (enlargeState.lightboxOpen) { e.preventDefault(); e.stopPropagation(); closeLightbox(); }
    return;
  }
  if (e.key === 'e' || e.key === 'E') {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault(); e.stopPropagation();
    enlargeState.lightboxOpen ? closeLightbox() : openLightbox();
    return;
  }
  if (enlargeState.lightboxOpen && enlargeState.carouselItems.length > 1) {
    if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); navigateCarousel(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); navigateCarousel(1); }
  }
}, true);

document.addEventListener('dblclick', (e) => {
  if (!enlargeState.enabled || enlargeState.lightboxOpen) return;
  const dialog = e.target.closest('[role="dialog"]');
  if (!dialog || dialog.offsetWidth < 300 || dialog.offsetHeight < 300) return;
  const isMedia = e.target.tagName === 'VIDEO' || e.target.tagName === 'IMG'
    || e.target.closest('video') || e.target.closest('img');
  if (isMedia) { e.preventDefault(); e.stopPropagation(); openLightbox(); }
}, true);

/* ═══════════════════════════════════════════════════════════════
   INIT
   ═══════════════════════════════════════════════════════════════ */

loadEnlargeSettings();
enlargeLog('Media Enlarge loaded (canvas theater mode)');
