# Changelog

## 0.3.0 (2026-12-22)

- Fixed: the app stopped as soon as a browser opened the manager or a feed, because the home screen app file (the manifest) wasn't sent correctly. One bad request can no longer stop the whole app.
- Fixed: `npm test` didn't run any tests on Node.js 22.
- Runs on a homelab server with no screen: it prints a link to manage it from another device, takes `--url` (or `ZOMS_FEED_URL`) for the address phones use, accepts names on your own network, and every option can be set with environment variables.
- Docker and docker compose files, and a systemd example.
- A reverse proxy on the same computer no longer makes every visitor a manager.
- Feed bridges: add your own RSSHub or RSS-Bridge in Settings to follow Instagram, X, Facebook and other sites that need a sign-in.
- Optional AI check: your own Ollama server looks at new pictures before they reach curated feeds, and anything it isn't sure about waits for you.
- GIFs posted from the Bluesky GIF picker now come in.
- Old posts are cleared every hour, even when nothing new is coming in.

## 0.2.0 (2026-12-15)

- New sources: Lemmy communities, Mastodon accounts and hashtags, Bluesky custom feeds, Tumblr blogs, any RSS or Atom feed, and folders on this computer. Quick add suggestions.
- Videos and GIFs play in feeds. TV mode moves on by itself, with full screen.
- Live filter in feeds: search, sources, pictures or videos, order, and unseen only.
- Hide a meme or a whole source from a feed. Sensitive posts are blurred until tapped.
- Setups for people: Just me, Young kid, Teen and Party screen, plus a full list of settings for each person, including quiet hours and daily limits.
- New house rules: blocked words with a "keep it light" list, what to do with adult posts, repeats, post age, posts per check, and video limits.
- Review can be filtered and searched, with approve all and skip all.
- Safer fetching: https only, nothing on your own network, a time limit on every download, and local files only from folders you add.
- Checking runs in the background with progress, reads up to three sources at once and downloads in parallel. Posts whose pictures fail to download are tried again.
- QR codes for feed links, and feeds can be added to a home screen as their own app.
- Backup and restore of people, links, sources and rules.
- Add many website feeds at once from an OPML file.
- Each source shows how many of its posts are in feeds, saved and hidden.
- A Share button in the feed, for people allowed links out.
- No outside fonts: pages use the fonts already on your device. Pages tell search engines to stay away.

## 0.1.0 (2026-12-15)

- First version: a manager to review posts and set up people and creators, and a swipe-and-play feed for each person.
- Reads public Bluesky posts read-only, with no sign-in.
- Skips sponsored posts, holds posts with words you choose, and always holds posts Bluesky marks as adult.
- Curated feeds get one batch a day. Old unsaved posts are cleared, and there's a storage limit.
- Demo mode with made-up data.
