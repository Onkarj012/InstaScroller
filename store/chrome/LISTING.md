# Chrome Web Store — listing copy

Paste into the [Chrome Developer Dashboard](https://chrome.google.com/webstore/devconsole) when uploading **Reels & Shorts AutoScroll** (formerly InstaAutoScroll).

---

## Package

Upload **`insta-scroller-chrome.zip`** from the repo root (build with `./scripts/build-chrome.sh`).

---

## Store listing

### Extension name

`Reels & Shorts AutoScroll`

### Short description (max 132 characters)

Auto-advance Instagram Reels and YouTube Shorts on the web. Timer or video-end mode. Optional media lightbox. Settings stay local.

### Detailed description

**Reels & Shorts AutoScroll** plays Instagram Reels and YouTube Shorts in Chrome without tapping “Next” every time. Turn it on from the toolbar popup. On Instagram it detects the **Reels feed** or **profile modal viewer**; on YouTube it advances the **Shorts** feed.

**Auto-scroll**

• Reels feed — scrolls to the next reel in the vertical feed  
• Profile viewer — uses Instagram’s Next control in the profile modal  
• YouTube Shorts — uses YouTube’s next-Short button  
• Smart detection — structure and ARIA labels, not fragile class names  
• **When video ends** or **after 5–120 seconds** (shorter videos still advance on end)  
• Master ON/OFF and live status in the popup  

**Media enlarge (optional, Instagram)**

• Press **E** or double-click media in a modal  
• Theater-style video view; scroll-zoom and pan on images  
• **Esc** to close  

**Privacy**

• Runs only on `*.instagram.com` and `www.youtube.com`  
• `storage` permission — preferences saved locally only  
• No analytics, accounts, or data sold to third parties  

**Requirements**

• Logged in to Instagram (for Reels)  
• Not affiliated with Instagram, Meta, YouTube, or Google  

**How to use**

1. Install and open [instagram.com](https://www.instagram.com).  
2. Click the extension icon → turn **ON**.  
3. Pick advance mode and delay.  
4. Open Reels, a reel from a profile, or a YouTube Short.  

---

## Category

**Productivity** or **Social & Communication**

---

## Language

English (add more locales later if needed)

---

## Privacy practices (dashboard form)

| Question | Answer |
|----------|--------|
| Single purpose | Auto-advance short-form video feeds: Instagram Reels and YouTube Shorts (plus an optional on-page media lightbox on Instagram) |
| Permission: `storage` | Save user settings locally (enabled, delay, modes) |
| User data collected? | **No** — or only “Usage” if Chrome forces a bucket; clarify nothing leaves the device |
| Data sold? | **No** |
| Data used for unrelated purposes? | **No** |
| Certified compliance | Select as applicable (e.g. not targeting regulated data) |

**Privacy policy URL** (host on GitHub before submit):

`https://github.com/Onkarj012/InstaScroller/blob/main/PRIVACY.md`

---

## Graphic assets (you provide)

| Asset | Size | Notes |
|-------|------|--------|
| Icon | 128×128 | Included in zip (`icons/icon-128.png`) |
| Screenshots | 1280×800 or 640×400 | Popup ON, Reels feed, modal viewer, optional lightbox |
| Small promo tile | 440×280 | Optional |
| Marquee | 1400×560 | Optional |

Put drafts in `store/chrome/assets/` (not bundled in the zip).

---

## Distribution

- **Visibility:** Public (or Unlisted for beta)  
- **Regions:** All regions you support  
- **Mature content:** No  
