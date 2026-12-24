# Changelog

## 0.7.0 (2026-12-23)

- 18+: adult posts have their own switch, off to begin with. In the Android app it's in Settings and asks if you're 18 or older. On a computer it's in the house rules, and you choose who sees them.
- With it on, search finds adult places too, and there's an 18+ topic under Good places to start. With it off, search tells you how many results it left out.
- Everything from an adult source counts as adult, even posts nobody marked, so it can't slip into someone else's feed.
- Adult posts stay blurred until tapped. You can turn the blur off.
- Turning 18+ off hides the adult posts that are already here.
- Anything adult that hints at someone under 18 is always left out, and there's no setting for that.

## 0.6.0 (2026-12-23)

- An Android app that needs no computer. It runs all of Zom's Feed on the phone and keeps everything there: every service, profiles, the player, the filter, saving and rules. It's under 200 KB and needs Android 10 or newer.
- In the app: share memes to other apps, save them to your gallery, and share pictures, videos or links from other apps to your feed.
- In the app: if you lose your connection or switch away in the middle of a check, it picks up where it was.
- Backups made on a computer can be restored in the app, and the other way around.

## 0.5.0 (2026-12-23)

- TV mode fills the whole screen. The menus slip away after a few seconds, words are big enough to read from the couch, and tall comics slide past by themselves with enough time to read them.
- A phone on its side shows the meme much bigger, with the words and buttons next to it.
- Add a short note when you send someone a meme. On a Curated feed, you see the note when you review it.
- Each profile can have its own order, like newest first for comics and shuffle for cats.
- The live filter finds every word you type, in any order, and looks in notes too.
- AI check: it tells you when a model can't see pictures, suggests ones on your server that can, and never asks one that can't. Turning it on tests the connection right away.
- Sources that have gone quiet show when their last new post came in.
- Feeds download about five times smaller, and checking for new posts takes almost nothing when there are none.
- Fixed: if you removed a source, or switched someone to Curated, while new posts were still coming in, those posts could follow the old rules.
- Fixed: the AI check could read an answer like "not safe" as safe.
- Fixed: a thin line of the next tab showed beside the + button on some phones.

## 0.4.0 (2026-12-22)

- Profiles: give a feed smaller feeds inside it, each following its own sources, and swap between them with tabs or the number keys. Each one shows what's new and keeps your place. Make them right in the feed, for anyone from the People tab, or on your first visit from what you like.
- Many more services: Pinterest, Flickr, DeviantArt, ArtStation, Odysee, Coub, Are.na, PeerTube, PieFed, Mbin, Pixelfed, Misskey, Loops, Threads accounts shared to the fediverse, Bluesky lists and starter packs, what's popular on a server, iNaturalist, Openverse, Wikimedia Commons, two art museums, NASA, random animals, dad jokes and old xkcd comics.
- Search: type a word to find communities, accounts, feeds and hashtags about it. Look at a source's latest pictures before you follow it.
- First visit: pick whose feed it is and what you like, and it follows good places to start.
- The player is rebuilt: posts with several pictures, tap to see it bigger, tall comics that scroll, a bar to move through videos, a grid, and a mixed order where sources take turns.
- Send memes to other people in the house. Curated feeds still wait for your OK.
- What you've seen follows you across devices. Saved memes download as one zip file.
- Review as a grid, and approve the good ones and skip the rest in one go.
- Send several files, a pasted picture or a link, with a caption.
- A PIN for the manager, a new manager link when you want one, and https with your own certificate.
- Starts by itself when you log in, on Linux, macOS and Windows.
- The same picture is recognized when it's been resized or saved again. New rule to skip posts tagged as made by AI. Adult results are left out of searches.
- Posts nobody reviews are forgotten after a while. People added later get what's already here.
- One site being down no longer stops the others, and it's checked less often until it's back.
- Fixed: leaving a page while its pictures were loading could stop the whole app.
- Fixed: posts with no date or a wrong date could keep newer ones from coming in.
- Data files can only be read by you, and saving keeps trying when the disk is full.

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
