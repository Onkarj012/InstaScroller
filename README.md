# Reels & Shorts AutoScroll

A cross-browser (Chrome MV3 + Firefox MV3) extension that automatically advances Instagram Reels and YouTube Shorts on the web. On Instagram it supports two navigation contexts: the vertical Reels feed and the profile-page modal viewer. On YouTube it advances the Shorts feed (`/shorts/<ID>`).

Formerly **InstaAutoScroll** (renamed in 1.2.0 when YouTube Shorts support was added).

## Features

- **Vertical Scroll Mode** — auto-scrolls to the next reel in the Reels feed (`/reels/`, `/reel/<ID>`)
- **Modal Chevron Mode** — clicks the "Next" button when viewing reels or photo posts from a profile page
- **YouTube Shorts** — clicks YouTube's "next Short" button on `/shorts/<ID>`
- **DOM-based detection** — identifies the navigation mode from the actual page structure, not the URL
- **Video-aware** — optionally skips ahead as soon as a video finishes
- **Configurable delay** — 5–120 seconds between advances
- **Clean lifecycle** — all timers, observers, and listeners are tracked and torn down properly

## Install

### Chrome

1. Clone or download this repository.
2. Open `chrome://extensions/` in Chrome.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the `scroller` project directory (uses root `manifest.json`, same as `chrome/manifest.json`).
5. The Reels & Shorts AutoScroll icon appears in the toolbar.

For Chrome Web Store upload: `./scripts/build-chrome.sh` → `insta-scroller-chrome.zip`.  
Listing copy, privacy policy, and checklist: [`store/chrome/`](store/chrome/).

### Firefox

Manifest differences (background `scripts` vs `service_worker`, Gecko data collection) live in `firefox/manifest.json`.

**Local testing**

1. Run `./scripts/build-firefox.sh` (output: `dist/firefox/` and `insta-scroller-firefox.zip`).
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and select `dist/firefox/manifest.json`.

**AMO upload**

Upload `insta-scroller-firefox.zip` from the project root (built by the script above).

The extension is removed after restart when loaded temporarily.

## Usage

1. Navigate to Instagram or YouTube Shorts in your browser.
2. Click the **Reels & Shorts AutoScroll** icon in the toolbar.
3. Toggle **ON**. The setting applies to every open tab.
4. Pick **When video ends** or **After a set time** (5–120s). Photo posts in the profile viewer always use the timer, since they have no video to finish.
5. The status bar shows the detected mode:
   - **Reels Feed (vertical scroll)** — when on `/reels/` or a reel opened from the feed
   - **Profile Viewer (side navigation)** — when viewing a reel/post from a profile page
   - **YouTube Shorts** — when on `/shorts/<ID>`
   - **End of list** — the profile viewer couldn't move on; it retries on the next finish or timer
   - **Inactive** — no reels or Shorts detected on the current page

---

## Selector & Heuristic Documentation

Instagram uses obfuscated, frequently-changing class names. This extension **never** relies on class names. Every selector is documented below with its rationale and update guidance.

### Modal / Chevron Mode Detection

| Selector                                                                  | What It Targets              | Why                                                                    | How to Update                                                                                                                                            |
| ------------------------------------------------------------------------- | ---------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `[role="dialog"]`                                                         | Modal overlay container      | WAI-ARIA landmark for dialogs; Instagram marks its overlays this way   | If Instagram stops using `role="dialog"`, look for other ARIA roles on the overlay (e.g., `role="presentation"` with a backdrop) or a `<dialog>` element |
| `button[aria-label="Next"]`                                               | Forward navigation chevron   | Accessibility label on the "next reel" button                          | If the label changes, inspect the button in DevTools → check `aria-label`. Common alternatives: `"Next post"`, `"Go forward"`, or locale-specific labels |
| `button[aria-label="Go Back"]` / `"Go back"`                              | Back navigation chevron      | Secondary confirmation that this is a navigation dialog                | Same approach — inspect for the new label                                                                                                                |
| Fallback: `<button>` with `<svg>` child positioned in right 40% of dialog | Forward chevron (structural) | If ARIA labels are absent, we locate buttons by structure and position | If Instagram restructures the button, adjust the `dialogRect.width * 0.6` threshold or check for different icon containers                               |
| Dialog size filter: `offsetWidth >= 300 && offsetHeight >= 300`           | Skip small dialogs           | Avoids matching confirmation/login modals                              | If the reel modal becomes smaller (unlikely for a media viewer), lower the thresholds                                                                    |

### Vertical Scroll Mode Detection

| Selector                                                 | What It Targets                                | Why                                                                          | How to Update                                                                                              |
| -------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `video`                                                  | All `<video>` elements                         | Semantic HTML; reels are rendered as native video elements                   | If Instagram switches to `<canvas>` or custom rendering, this will need a fundamentally different approach |
| Scrollable ancestor (`scrollHeight > clientHeight + 50`) | The feed scroll container                      | Instagram's reel feed uses a scrollable div with sections stacked vertically | The `+50` threshold avoids false positives from minor overflows; adjust if needed                          |
| Section height heuristic: `0.5 * vh < height < 1.5 * vh` | Individual reel sections                       | Each reel takes roughly one viewport height                                  | If Instagram changes to multi-reel viewports, widen the range or count visible videos differently          |
| `≥ 2` video sections required                            | Confirms this is a feed, not a standalone page | A single reel page shouldn't trigger feed-scroll behavior                    | If Instagram shows only 1 reel in its feed initially, lower to `>= 1` (but risk false positives)           |
| `<article>`, `<section>`, or direct child of container   | Reel section wrapper                           | Semantic elements used by Instagram around each reel's content               | If Instagram stops using semantic elements, the fallback (direct child) should still work                  |

### Vertical Scroll — Advance Method

| Method                                                                              | How                                                                | Fallback                                                                                                 |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `KeyboardEvent('keydown', { key: 'ArrowDown' })` dispatched on the container (bubbles to document) | Instagram's own JS listens for ArrowDown to navigate between reels | If Instagram changes its key handler, this may silently fail — the extension detects this and falls back |
| `container.scrollBy({ top: viewportHeight, behavior: 'smooth' })`                   | Raw scroll fallback                                                | If smooth-scrolling doesn't trigger Instagram's lazy-loading of the next reel, the timer will retry      |

### Video Tracking

| Method                                         | What It Does                                             | Edge Cases                                                              |
| ---------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------- |
| `ended` + `timeupdate` loop detection          | Detects when the current reel's video finishes playing   | Looping reels never fire `ended`; a jump from the last second to 0 counts as finished |
| Exponential backoff: 50ms → 100ms → … → 1600ms | Retries finding the `<video>` after navigation           | Instagram lazy-loads video elements; 6 retries cover up to ~2s of delay |
| `MutationObserver` on active container         | Detects when Instagram swaps/replaces `<video>` elements | Observer is scoped to the container; disconnected on mode change        |

Loop detection lives in `content/videoFinish.js` and is shared by the Instagram and YouTube scripts. It resets on `loadstart`/`durationchange` so a reused `<video>` switching to a new clip isn't counted as a loop.

### YouTube Shorts

| Selector / Method                                      | What It Targets              | How to Update                                                                 |
| ------------------------------------------------------ | ---------------------------- | ----------------------------------------------------------------------------- |
| `location.pathname.startsWith('/shorts/')`             | Shorts page                  | Shorts has one URL shape; no DOM detection needed                             |
| `ytd-reel-video-renderer[is-active] video`, `#shorts-player video` | Active Short's video | If both stop matching, inspect the playing Short's `<video>` ancestors in DevTools |
| `#navigation-button-down button`                       | "Next Short" button          | Fallback: `button[aria-label="Next video"]` (English only), then ArrowDown    |
| `yt-navigate-finish` event + 1s poll                   | SPA navigation / player swaps | The poll keeps tracking correct even if YouTube renames the event            |

---

## Known Limitations

1. **Login required** — Instagram requires authentication. The extension only works when you are logged in.
2. **Locale-dependent labels** — `aria-label="Next"` may differ in non-English Instagram UIs (e.g., `"Siguiente"` in Spanish). Future versions could add multi-locale support.
3. **Carousel posts** — In modal mode, carousel posts with multiple images/videos use the same "Next" button as reel navigation. The extension may skip through carousel slides instead of to the next post.
4. **Instagram updates** — Instagram frequently changes its DOM structure. While this extension avoids class names, structural changes may still require selector updates. See the table above for guidance.
5. **YouTube desktop only** — the script runs on `www.youtube.com`. The mobile site (`m.youtube.com`) uses a different DOM and isn't supported.
6. **Firefox temporary install** — Firefox only supports "Load Temporary Add-on" for unsigned extensions. The extension is removed after restart.
## File Structure

```
scroller/
├── manifest.json          # Chrome dev (same as chrome/manifest.json)
├── chrome/manifest.json   # MV3 service_worker background
├── firefox/manifest.json  # MV3 scripts background + Gecko settings
├── store/chrome/          # CWS listing, reviewer notes, checklist
├── PRIVACY.md             # Privacy policy (link in store dashboard)
├── scripts/
│   ├── build-chrome.sh
│   └── build-firefox.sh
├── popup/
│   ├── popup.html         # Extension popup UI
│   ├── popup.css          # Dark theme styles
│   └── popup.js           # Settings & messaging
├── content/
│   ├── videoFinish.js     # Shared loop/"ended" detection
│   ├── content.js         # Instagram detection + navigation logic
│   ├── mediaEnlarge.js    # Instagram media enlarge overlay
│   └── youtube.js         # YouTube Shorts auto-advance
├── background/
│   └── background.js      # Badge updates & message relay
├── icons/
│   ├── icon-16.png        # 16×16 toolbar icon
│   ├── icon-48.png        # 48×48 management page
│   └── icon-128.png       # 128×128 store / install
└── README.md
```

## License

MIT
