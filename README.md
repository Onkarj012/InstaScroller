# InstaAutoScroll

A cross-browser (Chrome MV3 + Firefox MV3) extension that automatically advances Instagram Reels on the web. Supports two navigation contexts: the vertical Reels feed and the profile-page modal viewer.

## Features

- **Vertical Scroll Mode** — auto-scrolls to the next reel in the Reels feed (`/reels/`, `/reel/<ID>`)
- **Modal Chevron Mode** — clicks the "Next" button when viewing reels from a profile page
- **DOM-based detection** — identifies the navigation mode from the actual page structure, not the URL
- **Video-aware** — optionally skips ahead as soon as a video finishes
- **Configurable delay** — 5–120 seconds between advances
- **Clean lifecycle** — all timers, observers, and listeners are tracked and torn down properly

## Install

### Chrome

1. Clone or download this repository.
2. Open `chrome://extensions/` in Chrome.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the `scroller` project directory.
5. The InstaAutoScroll icon appears in the toolbar.

### Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…**
3. Navigate to the project directory and select `manifest.json`.
4. The extension is loaded until Firefox restarts.

## Usage

1. Navigate to Instagram in your browser.
2. Click the **InstaAutoScroll** icon in the toolbar.
3. Toggle **ON**.
4. Adjust the **delay slider** (default 30s) and optionally uncheck **"Skip to next when video ends"**.
5. The status bar shows the detected mode:
   - **Reels Feed (vertical scroll)** — when on `/reels/` or a reel opened from the feed
   - **Profile Viewer (side navigation)** — when viewing a reel/post from a profile page
   - **Inactive** — no reels detected on the current page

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
| `KeyboardEvent('keydown', { key: 'ArrowDown' })` dispatched on container + document | Instagram's own JS listens for ArrowDown to navigate between reels | If Instagram changes its key handler, this may silently fail — the extension detects this and falls back |
| `container.scrollBy({ top: viewportHeight, behavior: 'smooth' })`                   | Raw scroll fallback                                                | If smooth-scrolling doesn't trigger Instagram's lazy-loading of the next reel, the timer will retry      |

### Video Tracking

| Method                                         | What It Does                                             | Edge Cases                                                              |
| ---------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------- |
| `video.addEventListener('ended', handler)`     | Detects when the current reel's video finishes playing   | Videos that loop (no `ended` event) are handled by the timer fallback   |
| Exponential backoff: 50ms → 100ms → … → 1600ms | Retries finding the `<video>` after navigation           | Instagram lazy-loads video elements; 6 retries cover up to ~2s of delay |
| `MutationObserver` on active container         | Detects when Instagram swaps/replaces `<video>` elements | Observer is scoped to the container; disconnected on mode change        |

---

## Known Limitations

1. **Login required** — Instagram requires authentication. The extension only works when you are logged in.
2. **Locale-dependent labels** — `aria-label="Next"` may differ in non-English Instagram UIs (e.g., `"Siguiente"` in Spanish). Future versions could add multi-locale support.
3. **Carousel posts** — In modal mode, carousel posts with multiple images/videos use the same "Next" button as reel navigation. The extension may skip through carousel slides instead of to the next post.
4. **Instagram updates** — Instagram frequently changes its DOM structure. While this extension avoids class names, structural changes may still require selector updates. See the table above for guidance.
5. **Firefox temporary install** — Firefox only supports "Load Temporary Add-on" for unsigned extensions. The extension is removed after restart.
6. **No icon PNGs** — Placeholder icons must be added manually (16×16, 48×48, 128×128 PNG files in the `icons/` directory).

## File Structure

```
scroller/
├── manifest.json          # Cross-browser MV3 manifest
├── popup/
│   ├── popup.html         # Extension popup UI
│   ├── popup.css          # Dark theme styles
│   └── popup.js           # Settings & messaging
├── content/
│   └── content.js         # Detection + navigation logic
├── background/
│   └── background.js      # Badge updates & message relay
├── icons/
│   ├── icon-16.png        # Toolbar icon
│   ├── icon-48.png        # Extension management page
│   └── icon-128.png       # Chrome Web Store / install
└── README.md
```

## License

MIT
