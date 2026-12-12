# Chrome Web Store — submission checklist

## Before upload

- [ ] Run `./scripts/build-chrome.sh` → `insta-scroller-chrome.zip`
- [ ] Confirm `manifest.json` in zip has `"version": "1.2.0"` and `service_worker` background
- [ ] Push `PRIVACY.md` to GitHub `main` (policy URL must be live)
- [ ] Add screenshots to `store/chrome/assets/` (1280×800 recommended)
- [ ] $5 one-time Chrome Web Store developer registration (if new account)

## Developer Dashboard

- [ ] Upload `insta-scroller-chrome.zip`
- [ ] Store listing: copy from `LISTING.md`
- [ ] Privacy policy URL: `https://github.com/Onkarj012/InstaScroller/blob/main/PRIVACY.md`
- [ ] Privacy practices questionnaire (no collection / local storage only)
- [ ] Single purpose: auto-advance short-form video feeds (Instagram Reels, YouTube Shorts)
- [ ] Store name changed to **Reels & Shorts AutoScroll** (from InstaAutoScroll)
- [ ] Existing users will see a new permission prompt for youtube.com; Chrome disables the extension until they accept
- [ ] Testing instructions: copy from `REVIEWER_NOTES.md`
- [ ] Icon + screenshots uploaded
- [ ] Submit for review

## After approval

- [ ] Tag release in git matching store version
- [ ] Update README with Chrome Web Store link
