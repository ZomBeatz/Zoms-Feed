# Zom's Feed

**By ZomBeatz Media.** Just memes, and a good time looking at them.

Follow public sources from Bluesky, Lemmy, Mastodon, Tumblr, any website with a feed, or a folder on your computer. Give each person in the house their own feed, set up the way that suits them. Feeds play like a swipe-and-play deck, one meme at a time, with videos and GIFs that play on their own.

No ads, no algorithm, no sign-in. It runs on your own computer.

## Try the demo

```bash
npm run demo
```

Open http://localhost:4871/. The demo has four made-up people set up four different ways. It never goes online and is thrown away when you stop it with Ctrl+C.

## Run it for real

Needs Node.js 20 or newer. There's nothing to install.

```bash
npm start
```

Open http://localhost:4870/, then:

1. **People:** add someone and pick a setup: *Just me*, *Young kid*, *Teen* or *Party screen*. Change anything after.
2. **Sources:** paste a link or name, or use **Quick add**.
3. **Review:** swipe right to approve, left to skip. Filter by source, search, or approve a whole batch.
4. Send each person their **feed link** from the People tab.

To open feed links on phones, tablets and TVs on your Wi-Fi, run `npm start -- --lan`. Then press **Show a code for phones** on the People tab and point the phone's camera at it. On the phone, use *Add to Home Screen* and the feed opens like its own app.

Options: `--port 4870`, `--data ./data`, `--lan`, `--demo`.

## What you can follow

| Paste this | What it is |
| --- | --- |
| `name.bsky.social`, a Bluesky profile link, or a custom feed link | Bluesky |
| `c/memes@lemmy.world` or a community link | Lemmy community |
| `@name@mastodon.social` | Mastodon or other fediverse account |
| `#catsofmastodon@mastodon.social` | Mastodon hashtag |
| `name.tumblr.com` | Tumblr blog |
| `https://xkcd.com` | Any website with an RSS or Atom feed |
| `~/Pictures/Memes` | A folder on this computer |

**Can't be followed:** Reddit, Instagram, TikTok, X, Facebook, Threads, iFunny, Imgur, Pinterest and 9GAG only show posts to people or apps that sign in. Zom's Feed never signs in, so it leaves them alone.

## In a feed

- Swipe left or up for the next one, right or down to go back. Keys: → ↓ Space and ← ↑.
- **Double-tap** to save. Saved ones stay under **Saved**.
- Videos and GIFs play on their own, muted unless the feed is set to start with sound. Tap a video to pause it.
- **Live filter** (F): search, pick sources, pictures only or GIFs and videos only, change the order, or only see ones you haven't seen. It updates as you type.
- **⋯ menu** (H): hide a meme, or everything from that source.
- **TV mode** (P): moves on by itself and keeps the screen awake. Full screen hides everything but the memes.
- Posts marked sensitive are blurred until tapped, if they're allowed in at all.
- Press **?** for every shortcut.

## Settings for different situations

**For each person:** Everything or Curated, pictures per day, a daily limit, days kept, order (story, newest, most liked, shuffle), TV mode seconds, quiet hours (like `21:00-07:00`), videos on or off, sound on start, captions, where it's from, links out and downloads, sensitive posts, saving, the live filter, hiding, and asking for new sources.

**House rules:** skip sponsored posts; what to do with posts marked adult (never let in, hold for review, or let in for chosen people); words that are never let in, with a one-click "keep it light" list; words that hold posts for curated feeds; how often to check; most posts per source per check; how old a post can be; skipping repeats of the same picture; video downloads and their size limit; and a storage limit.

**For each source:** review first, auto-approve or pause; who gets it; hot, top or newest (Lemmy); a minimum number of likes; and most posts per check.

## Moving from a feed reader

Export your feeds as an OPML file, then on the **Sources** tab open *What can I paste?* and choose **add them all at once…**. Each feed is checked in the background.

## Backups

Settings > Backup downloads your people, their feed links, your sources and your rules as one file, and restores them on another computer. Pictures aren't included. Keep backups private, since they hold everyone's feed links.

## Your accounts stay safe

- Zom's Feed has no accounts, passwords or tokens. It can't post, like or follow anything.
- It only sends plain https requests for public posts. It refuses addresses on your own network (your router, this computer, other devices), checked on every connection and redirect.
- Pictures and videos are checked by their actual bytes before they're saved. SVG and other active files are never accepted.
- Files on this computer are only read from folders you add yourself. A website can't point Zom's Feed at them.
- Everything is saved on this computer in `data/`, which git ignores.
- Managing only works from this computer, or with the manager link shown in Settings when you use `--lan`. A feed link only opens that one person's feed.

## Development

```bash
npm test
```

- `server/index.mjs`: the web server
- `server/feed.mjs`: the rules for who sees what, and when
- `server/sources.mjs`: the reader for each kind of source
- `server/net.mjs`: the one way it goes online
- `server/store.mjs`: saving to disk
- `server/demo.mjs`: the demo
- `web/`: the manager and feed pages, styled with the ZomBeatz design system

## License

MIT. See [LICENSE](LICENSE).
