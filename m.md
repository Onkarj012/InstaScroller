Here is copy you can paste into **Firefox Add-ons (AMO)**. Field names match the Developer Hub upload form.

---

## Summary (short — ~250 characters)

Auto-advance Instagram Reels and YouTube Shorts in your browser. Works in the Reels feed, the Instagram profile viewer, and the Shorts feed. Timer or video-end advance, optional media lightbox. Settings stay on your device.

---

## Description (full listing)

**Reels & Shorts AutoScroll** (formerly InstaAutoScroll) plays Instagram Reels and YouTube Shorts on the web without tapping “Next” every time. Turn it on from the toolbar popup. On Instagram it detects whether you’re in the **Reels feed** or the **profile modal viewer**; on YouTube it advances the **Shorts** feed.

### Auto-scroll

- **Reels feed** — moves to the next reel in the vertical feed (`/reels/`, single reel pages, etc.)
- **Profile viewer** — clicks Instagram’s “Next” control when reels open in the profile modal
- **YouTube Shorts** — clicks YouTube’s next-Short button on `youtube.com/shorts/`
- **Smart detection** — uses page structure (ARIA labels, layout), not fragile class names
- **Two advance modes:**
  - **When video ends** — skip as soon as the current reel finishes
  - **After a set time** — configurable delay from **5 to 120 seconds** (if the video is shorter, it still advances when the video ends)
- **Master ON/OFF** toggle in the popup; status shows the active mode (feed, modal, Shorts, or inactive)

### Media enlarge (optional, Instagram)

- Press **E** or **double-click** media in a modal to open a fullscreen-style lightbox
- **Theater mode** for videos (mirrors the page video without breaking auto-scroll)
- **Scroll-to-zoom** and pan on images; carousel navigation inside the lightbox
- Press **Esc** to close

### Privacy

- Runs **only on `*.instagram.com` and `www.youtube.com`**
- Uses **`storage`** to save your preferences (on/off, delay, enlarge settings) **locally in the browser**
- **Does not collect, transmit, or sell user data** — declared as `none` in the manifest
- **Not affiliated with Instagram, Meta, YouTube, or Google**

### Requirements

- You must be **logged in to Instagram** in the browser for Reels
- Instagram’s web UI changes over time; if navigation breaks after an Instagram update, a future extension update may be needed

### How to use

1. Install the extension and open [instagram.com](https://www.instagram.com).
2. Click the **Reels & Shorts AutoScroll** toolbar icon.
3. Turn **ON** and pick your advance mode and delay.
4. Open Reels, a reel from a profile, or a YouTube Short and let it run.

---

## Notes for reviewers

**What this extension does**  
Content scripts on `*://*.instagram.com/*` and `*://www.youtube.com/*` only. They auto-advance Reels (feed scroll or modal “Next” button) and YouTube Shorts (next-Short button), and optionally show a client-side media lightbox on Instagram. Version 1.2.0 adds Shorts and renames the add-on from InstaAutoScroll. The background script updates the toolbar badge and relays popup ↔ content messages.

**Permissions**  
- `storage` — saves user settings locally (`enabled`, advance mode, delay, media-enlarge options). No remote servers, analytics, or accounts.

**Data collection**  
`browser_specific_settings.gecko.data_collection_permissions.required` is `["none"]`. No personal data is collected or transmitted outside the browser.

**How to test (desktop Firefox 140+)**  
1. Log in to Instagram.  
2. Open the extension popup → turn **ON** → choose “When video ends” or “After a set time” (e.g. 10s).  
3. **Feed:** go to `/reels/` or open a reel from the feed — confirm it advances to the next reel.  
4. **Modal:** open a profile → open a reel/post in the modal — confirm it advances via the Next control.  
5. **Media enlarge:** in a modal, double-click an image/video or press **E** — lightbox opens; **Esc** closes.  
6. **YouTube:** open any Short at `youtube.com/shorts/` — confirm it advances when the Short finishes (or after the timer).  
7. Toggle **OFF** — advancing should stop immediately.

**Implementation notes**  
- Selectors use `role`, `aria-label`, and structure (e.g. `button[aria-label="Next"]`), not Instagram class names.  
- Firefox build uses `background.scripts` (not `service_worker`) per MV3 on Firefox.  
- Icons are 16×16, 48×48, and 128×128 as required.

**Not affiliated** with Instagram / Meta or YouTube / Google. Instagram features need a normal Instagram account and session.

---

## Optional: Chrome Web Store (if you also publish there)

**Short description**  
Auto-advance Instagram Reels and YouTube Shorts on the web — timer or video-end, optional media lightbox. Local settings only.

**Detailed description**  
Use the full **Description** block above (Chrome allows similar length).

---

If you want, I can shorten the summary further or add a **Privacy Policy** paragraph for a hosted policy URL (AMO sometimes asks for one even when collection is `none`).