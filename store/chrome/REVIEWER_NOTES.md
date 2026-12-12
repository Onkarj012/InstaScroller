# Chrome Web Store — private testing notes

Paste into **Testing instructions** (or similar private reviewer field) in the Developer Dashboard.

---

## What this extension does

Content scripts run on `*://*.instagram.com/*` and `*://www.youtube.com/*` only. They:

1. Auto-advance Instagram Reels (vertical feed scroll or modal “Next” button).  
2. Auto-advance YouTube Shorts (YouTube’s next-Short button) on `/shorts/` pages.  
3. Optionally show a client-side media lightbox on Instagram (keyboard **E**, double-click, **Esc** to close).

Version 1.2.0 adds YouTube Shorts and renames the extension from InstaAutoScroll.

Background service worker: badge updates and message relay between popup and content scripts.

## Permissions justification

| Permission | Why |
|------------|-----|
| `storage` | Persist user settings locally (`enabled`, advance mode, delay, media-enlarge toggles). No remote sync. |

No `tabs`, `host_permissions`, or broad `<all_urls>` access. Site access is declared only via `content_scripts.matches` for Instagram and YouTube.

## Privacy

No data is transmitted to developer servers. See `PRIVACY.md` in the repository.

## How to test

1. Install the uploaded package (or load unpacked from `dist/chrome/`).  
2. Log in to [instagram.com](https://www.instagram.com).  
3. Open the extension popup → turn **ON** → choose “When video ends” or “After a set time” (e.g. 10s).  
4. **Feed:** Open `/reels/` or a reel from the feed — confirm automatic advance to the next reel.  
5. **Modal:** Open a profile → open a reel in the modal — confirm advance via Next.  
6. **Media enlarge:** In a modal, double-click media or press **E** — lightbox opens; **Esc** closes.  
7. **YouTube:** Open any Short at `youtube.com/shorts/` — confirm it moves to the next Short when the current one finishes (or after the timer).  
8. Turn **OFF** — advancing stops.  

## Implementation notes

- Selectors use `role`, `aria-label`, and layout (e.g. `button[aria-label="Next"]`), not Instagram CSS class names.  
- MV3 service worker background (`background/background.js`).  
- Icons: 16×16, 48×48, 128×128 PNG.  

## Disclaimer

Not affiliated with Instagram, Meta, YouTube, or Google. Instagram features need a normal Instagram account and session.
