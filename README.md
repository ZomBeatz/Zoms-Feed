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

Options: `--port 4870`, `--data ./data`, `--lan`, `--url http://homelab.lan:4870`, `--demo`. Each one can also be set with `ZOMS_FEED_PORT`, `ZOMS_FEED_DATA`, `ZOMS_FEED_LAN=1` and `ZOMS_FEED_URL`.

## Run it on a homelab server

A server with no screen works too. Start it with `--lan`, and with `--url` set to the address your phone uses to reach the server:

```bash
npm start -- --lan --url http://192.168.1.20:4870
```

It prints a **Manage it from another device** link. Open that link once on your phone or laptop and that device can manage everything from then on. Keep it private, since anyone with it can change your setup.

`--url` can be the server's IP address, a name like `http://homelab.lan:4870`, or the address of a reverse proxy in front of it. Names that only exist on your own network (`homelab`, `nas.local`, `feed.lan`, `feed.home.arpa`) work with `--lan`; any other name has to be the one in `--url`.

**With Docker:** change `ZOMS_FEED_URL` in `docker-compose.yml`, then:

```bash
docker compose up -d
docker compose logs zoms-feed    # shows the manager link
```

Your data stays in the `zoms-feed-data` volume. To follow a folder of memes on the server, uncomment the folder line in `docker-compose.yml` and add `/memes` on the Sources tab.

**With systemd** (Node.js 20 or newer installed, the app in `/opt/zoms-feed`), make a user for it (`sudo useradd -r zomsfeed && sudo chown -R zomsfeed /opt/zoms-feed`), save this as `/etc/systemd/system/zoms-feed.service`, then run `sudo systemctl enable --now zoms-feed` and `journalctl -u zoms-feed` for the manager link:

```ini
[Unit]
Description=Zom's Feed
After=network-online.target

[Service]
WorkingDirectory=/opt/zoms-feed
ExecStart=/usr/bin/node server/index.mjs --lan --url http://192.168.1.20:4870
Restart=on-failure
User=zomsfeed

[Install]
WantedBy=multi-user.target
```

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

| A feed link from your own RSSHub or RSS-Bridge | Instagram, X, Facebook and more, through a bridge you run (below) |

**Can't be read directly:** Reddit, Instagram, TikTok, X, Facebook, Threads, iFunny, Imgur, Pinterest and 9GAG only show posts to people or apps that sign in. Zom's Feed never signs in, so it doesn't read them by itself. There are two ways to bring them in anyway.

### Through a feed bridge you run

[RSSHub](https://docs.rsshub.app) and [RSS-Bridge](https://github.com/RSS-Bridge/rss-bridge) are free apps you can run on your homelab (both have Docker images). They turn accounts on many sites into feeds. Any sign-in or token a site needs is set up in the bridge, following its own guide, so Zom's Feed still never holds a password.

1. Run the bridge and set up the sites you want in it.
2. In Zom's Feed, open **Settings > Feed bridges** and add the bridge's address, like `http://192.168.1.20:1200`.
3. Make a feed link in the bridge for the account you want, and paste it on the **Sources** tab.

For RSSHub, a feed link looks like `http://192.168.1.20:1200/twitter/user/NASA` or `http://192.168.1.20:1200/instagram/user/nasa`. Check the RSSHub docs for the exact route and what each site needs, since sites change often. RSS-Bridge has a page that builds the link for you.

The bridge addresses you add are the only places on your own network Zom's Feed will read from, and plain http is only allowed for them.

### Through a folder

Any tool that saves pictures into a folder works: a downloader you run on a schedule, a phone app that syncs to the server, or memes you save by hand. Add the folder on the Sources tab and new files show up at the next check.

## AI check for kids' feeds (optional)

If you run [Ollama](https://ollama.com) on your homelab, Zom's Feed can ask it to look at each new picture before it reaches a curated feed.

1. On the Ollama server, get a model that can see pictures: `ollama pull llava` (or `llama3.2-vision`, `gemma3`, `moondream`).
2. In **Settings > AI check for kids' feeds**, add the server's address, like `http://192.168.1.20:11434`, and the model name. Press **Test the connection**.
3. Turn it on.

Pictures the AI isn't sure about wait on the Review tab with its reason, even from sources set to auto-approve. Videos and GIFs can't be checked, so by default they wait too. The AI can be wrong both ways: it only ever holds posts back for you, it never lets anything in by itself. Pictures are only sent to your own server.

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
- It only sends plain https requests for public posts. It refuses addresses on your own network (your router, this computer, other devices), checked on every connection and redirect. The only exceptions are a feed bridge or AI server you add yourself in Settings.
- Pictures and videos are checked by their actual bytes before they're saved. SVG and other active files are never accepted.
- Files on this computer are only read from folders you add yourself. A website can't point Zom's Feed at them.
- Everything is saved on this computer in `data/`, which git ignores.
- Managing only works from this computer, or with the manager link shown in Settings (and printed when it starts) when you use `--lan`. Behind a reverse proxy on the same computer, visitors still need the manager link. A feed link only opens that one person's feed.

## Development

```bash
npm test
```

The tests start the real app with a pretend feed bridge and a pretend AI server on your computer, so they never go online.

- `server/index.mjs`: the web server
- `server/feed.mjs`: the rules for who sees what, and when
- `server/sources.mjs`: the reader for each kind of source
- `server/net.mjs`: the one way it goes online
- `server/ai.mjs`: the optional AI check
- `server/store.mjs`: saving to disk
- `server/demo.mjs`: the demo
- `web/`: the manager and feed pages, styled with the ZomBeatz design system

## License

MIT. See [LICENSE](LICENSE).
