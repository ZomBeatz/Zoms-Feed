# Zom's Feed

**By ZomBeatz Media.** Just memes, and a good time looking at them.

Follow memes and pictures from more than 30 services in one place, and give each person in the house their own feed, set up the way that suits them. Make profiles like *Cats* or *Work break* and swap between them. Feeds play like a swipe-and-play deck, one meme at a time, with videos and GIFs that play on their own.

No ads, no algorithm, no sign-in. It runs on your own computer, or [all by itself on an Android phone](#on-an-android-phone-without-a-computer).

![The feed on a phone: one meme at a time with profile tabs at the top, making a new profile, a tall comic opened up, and the grid](docs/feed.png)

![A TV showing one meme across the whole screen, and a phone on its side with the words and buttons next to the meme](docs/tv.png)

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

Open http://localhost:4870/, pick whose feed it is and what you like, and press **Start my feed**. After that:

- **Sources:** search a word like *capybara*, or paste a link. Press **Look** to see a source's latest pictures before you follow it.
- **People:** add someone and pick a setup: *Just me*, *Young kid*, *Teen* or *Party screen*. Change anything after. Send them their **feed link** from here.
- **Review:** for Curated feeds. Swipe right to approve and left to skip, or use the grid to pick the good ones all at once.
- **Feeds:** see what everyone has, or send something yourself: files, a pasted picture, or a link.

![Reviewing new posts as a grid](docs/review.png)

## What you can follow

| Service | Paste or search this |
| --- | --- |
| Bluesky | `name.bsky.social`, or a link to an account, custom feed, list or starter pack |
| Lemmy, PieFed, Mbin | `c/memes@lemmy.world`, or a community link |
| Mastodon, Pixelfed, Misskey, Loops, Threads accounts shared to the fediverse | `@name@mastodon.social`, or a profile link |
| Fediverse hashtags | `#catsofmastodon` |
| What's popular on a Mastodon, Lemmy or PeerTube server | `popular@mastodon.social` |
| PeerTube | A channel link, or `peertube: capybara` to search every server |
| Tumblr | `name.tumblr.com` |
| Pinterest | A link to a public board or person |
| Flickr | A link to a tag, person or group |
| DeviantArt | A link to a tag or artist |
| ArtStation | A link to an artist |
| Odysee | A channel link |
| Coub | `coub: cats`, or a channel link |
| Are.na | A board link |
| Substack, Medium, WordPress, webcomics, blogs, news | The address of the site. Its feed is found for you |
| Random animals | `random: dogs`, `cats`, `funny cats`, `http cats`, `capybaras`, `bunnies`, `foxes` or `ducks` |
| Dad jokes and old xkcd comics | `dad jokes`, `random: xkcd` |
| iNaturalist | `wild: capybara` |
| Openverse | `pictures: capybara` |
| Wikimedia Commons | `commons: capybara` |
| Art Institute of Chicago, Cleveland Museum of Art | `art: cats` |
| NASA | `space: nebula` |
| A folder on this computer | `~/Pictures/Memes` |

**Can't be read directly:** Reddit, Instagram, TikTok, X, Facebook, iFunny, Imgur, 9GAG, Giphy and YouTube only work for people or apps that sign in, or don't allow apps like this one. Zom's Feed never signs in, so it doesn't read them by itself. You can save a picture from there and send it yourself, or bring them in one of these ways.

### Through a feed bridge you run

[RSSHub](https://docs.rsshub.app) and [RSS-Bridge](https://github.com/RSS-Bridge/rss-bridge) are free apps you can run on your own server (both have Docker images). They turn accounts on many sites into feeds. Any sign-in or token a site needs is set up in the bridge, following its own guide, so Zom's Feed still never holds a password.

1. Run the bridge and set up the sites you want in it.
2. In Zom's Feed, open **Settings > Feed bridges** and add the bridge's address, like `http://192.168.1.20:1200`.
3. Make a feed link in the bridge for the account you want, and paste it on the **Sources** tab.

For RSSHub, a feed link looks like `http://192.168.1.20:1200/twitter/user/NASA`. Check the RSSHub docs for the exact route and what each site needs, since sites change often. RSS-Bridge has a page that builds the link for you.

The bridge addresses you add are the only places on your own network Zom's Feed reads from, and plain http is only allowed for them.

### Through a folder

Any tool that saves pictures into a folder works: a downloader you run on a schedule, a phone app that syncs to the server, or memes you save by hand. Add the folder on the Sources tab and new files show up at the next check.

Moving from a feed reader? Export your feeds as an OPML file, then on the **Sources** tab open *What can I paste?* and add them all at once.

## Profiles

A profile is a smaller feed inside someone's feed, with its own sources: just the cats, only comics, or something calm for work. Make as many as 20 and swap between them with the tabs at the top.

- **Make one:** press **+** next to the tabs, name it and pick its sources. Or turn on a few sources in the live filter and press *Save these as a profile*.
- **Swap:** tap a tab, or press 1 to 9. Each profile shows how many memes you haven't seen, and keeps your place while you're in another one.
- **Add to one while you look:** the **⋯ menu** on a meme has *Profiles with* its source. Tap a profile to put that source in it.
- **Order:** each profile can have its own, like newest first for comics and shuffle for cats.
- **Everything** stays as the first tab. Turn it off if you only want your profiles.
- **On a TV or tablet:** each profile has its own link, on the **People** tab, so a screen can always open the same one.

You can set up profiles for other people on the **People** tab too, and choose whether they can change them. A profile only shows posts that person already gets, so a Curated feed still waits for your OK. On your first visit, Zom's Feed can make one for each thing you like.

## In a feed

- Swipe left or up for the next one, right or down to go back. Keys: → ↓ Space and ← ↑. The mouse wheel works too.
- **Double-tap** to save. Saved ones stay under **Saved**, and can be downloaded together as one zip file.
- **Tap** a picture to see it bigger. Tall comics fill the width and scroll.
- Posts with several pictures step through them one by one.
- Videos and GIFs play on their own, muted unless the feed is set to start with sound. Tap a video to pause it, or drag the bar under it.
- **Grid** (G): see many at once and jump to any of them.
- **Live filter** (F): search words in any order, pick sources, pictures only or GIFs and videos only, change the order, or only see ones you haven't seen. It updates as you type.
- **⋯ menu** (H): send a meme to someone else in the house, with a note if you like, or hide it, or hide everything from that source.
- **TV mode** (P): moves on by itself. After a few seconds everything but the meme slips away, and tall comics slide past so you can read them from the couch. Move the mouse or press a key to get the buttons back.
- **Turn your phone sideways** and the words and buttons move next to the meme.
- Adult and sensitive posts are off to begin with. If you let them in, they're blurred until tapped.
- What you've seen is remembered across your devices.
- Press **?** for every shortcut.

## Settings for different situations

**For each person:** Everything or Curated, pictures per day, days kept, order (mixed, oldest new one first, newest, most liked, shuffle), TV mode seconds, quiet hours, videos on or off, sound on start, captions, where it's from, links out and downloads, sensitive posts, saving, the live filter, hiding, sending to others, making their own profiles, and asking for new sources.

**House rules:** skip sponsored posts; skip posts tagged as made by AI; skip the same picture even when it's been resized; what to do with adult posts (never let in, hold for review, or let in for chosen people); words that are never let in, with a one-click "keep it light" list; words that hold posts for Curated feeds; how often to check; most posts per source per check; how old a post can be; how long unreviewed posts wait; video downloads and their size limit; and a storage limit.

**For each source:** review first, auto-approve or pause; who gets it; which profiles it's in; hot, top or newest where the service has it; a minimum number of likes; most posts per check; and its name.

**PIN:** lock the manager so only you can change things. Feeds stay open. Forgot it? Start once with `npm start -- --reset-pin`.

## AI check for kids' feeds (optional)

If you run [Ollama](https://ollama.com) on your own server, Zom's Feed can ask it to look at each new picture before it reaches a Curated feed.

1. On the Ollama server, get a model that can see pictures: `ollama pull llava` (or `llama3.2-vision`, `gemma3`, `moondream`).
2. In **Settings > AI check for kids' feeds**, add the server's address, like `http://192.168.1.20:11434`, and the model name. Press **Test the connection**. It says so if the model can only read text.
3. Turn it on.

Pictures the AI isn't sure about wait on the Review tab with its reason, even from sources set to auto-approve. Videos and GIFs can't be checked, so by default they wait too. The AI can be wrong both ways: it only ever holds posts back for you, and never lets anything in by itself. Pictures are only sent to your own server.

## Phones, tablets and TVs

```bash
npm start -- --lan
```

Then press **Show a code for phones** on the People tab and point the phone's camera at it. On the phone, use *Add to Home Screen* and the feed opens like its own app. To manage from another device, open the manager link that's printed when it starts, or shown in Settings.

Phones only allow the Share button and keeping the screen on over https. If you have a certificate for this computer, add `--cert file --key file` and everything is served over https instead.

## On an Android phone, without a computer

The Android app is the whole thing on your phone: the same services, profiles, player and filters, made for one person. Nothing runs anywhere else and everything stays on the phone. It's under 200 KB, because it uses the browser engine Android already has.

![The Android app: picking what you like on the first visit, a meme playing, the grid, and what you follow](docs/android.png)

1. On your phone, open the [releases page](https://github.com/ZomBeatz/Zoms-Feed/releases) and download the file ending in `.apk`.
2. Open it. Android asks if your browser may install apps. Allow it, then go back and press Install.
3. Pick what you like and press **Start my feed**.

It needs Android 10 or newer. Good to know:

- It looks for new memes while it's open, never in the background. By itself it only does that on Wi-Fi. You can change that in Settings.
- Share a picture, a video or a link from another app and pick Zom's Feed to add it to your feed.
- Adult posts are off until you turn on 18+ in Settings and say you're 18 or older. Then search finds adult places too. Anything adult that hints at someone under 18 is always left out.
- Save to gallery and Share work like in any other app.
- To bring your sources over from a computer, save a backup in Settings there and restore it on the phone. Your People, folders, feed bridges and the AI check stay on the computer.
- Pictures use up to 500 MB, and the oldest go first. Saved ones stay.
- Removing the app removes everything in it, so save a backup first if you want to keep your setup.

[android/README.md](android/README.md) explains how it's put together and how to build it yourself.

## Keep it running

Start it by itself whenever you log in, on Linux, macOS or Windows. Options for `npm start` go at the end:

```bash
npm run autostart -- on --lan
```

Turn that off with `npm run autostart -- off`. To see what it would write first, use `show` instead of `on`.

## Run it on a homelab server

A server with no screen works too. Start it with `--lan`, and with `--url` set to the address your phone uses to reach the server:

```bash
npm start -- --lan --url http://192.168.1.20:4870
```

It prints a **Manage from elsewhere** link. Open that link once on your phone or laptop and that device can manage everything from then on. Keep it private, since anyone with it can change your setup.

`--url` can be the server's IP address, a name like `http://homelab.lan:4870`, or the address of a reverse proxy in front of it. Names that only exist on your own network (`homelab`, `nas.local`, `feed.lan`, `feed.home.arpa`) work with `--lan`. Any other name has to be the one in `--url`.

**With Docker:** change `ZOMS_FEED_URL` in `docker-compose.yml`, then:

```bash
docker compose up -d
```

`docker compose logs zoms-feed` shows the manager link. Your data stays in the `zoms-feed-data` volume. To follow a folder of memes on the server, uncomment the folder line in `docker-compose.yml` and add `/memes` on the Sources tab.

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

## Options

| Option | What it does |
| --- | --- |
| `--lan` | Let other devices on your Wi-Fi open feeds |
| `--port 4870` | Use another port |
| `--data ./data` | Keep everything in another folder |
| `--open` | Open the manager in your browser |
| `--url http://homelab.lan:4870` | The address other devices use, for feed links and codes |
| `--cert file --key file` | Serve over https with your own certificate |
| `--reset-pin` | Forget the manager PIN |
| `--demo` | The made-up demo |

The main ones can also be set with `ZOMS_FEED_LAN=1`, `ZOMS_FEED_PORT`, `ZOMS_FEED_DATA` and `ZOMS_FEED_URL`.

## Backups

Settings > Backup downloads your people, their feed links, your sources and your rules as one file, and restores them on another computer. Pictures aren't included. Keep backups private, since they hold everyone's feed links.

## Your accounts stay safe

- Zom's Feed has no accounts, passwords or tokens for any service. It can't post, like or follow anything.
- It only sends plain https requests for public posts, and says what it is when it does. It refuses addresses on your own network (your router, this computer, other devices), checked on every connection and redirect. The only exceptions are a feed bridge or AI server you add yourself in Settings.
- Pictures and videos are checked by their actual bytes before they're saved. SVG and other active files are never accepted.
- Files on this computer are only read from folders you add yourself. A website can't point Zom's Feed at them.
- People on Bluesky who ask not to be shown to strangers aren't.
- Everything is saved on this computer in `data/`, which git ignores and only you can read.
- Managing only works from this computer, or with the manager link when you use `--lan`. Behind a reverse proxy on the same computer, visitors still need the manager link. A feed link only opens that one person's feed.

## Development

```bash
npm test
```

The tests start the real app with a pretend feed bridge and a pretend AI server on your computer, so they never go online.

- `server/index.mjs`: the web server
- `server/feed.mjs`: the rules for who sees what, and when
- `server/defaults.mjs`: every setting and its starting value
- `server/sources.mjs`: the list of services, suggestions and search
- `server/services/`: the reader for each service
- `server/net.mjs`: the one way it goes online
- `server/ai.mjs`: the optional AI check
- `server/look.mjs`: spots the same picture in another size
- `server/store.mjs`: saving to disk
- `server/demo.mjs`: the demo
- `web/`: the manager and feed pages, styled with the ZomBeatz design system
- `android/`: the Android app, which runs the files above on a phone

To add a service, add an object with `match`, `profile` and `posts` to a file in `server/services/`. `server/services/collections.mjs` has the shortest examples.

## License

MIT. See [LICENSE](LICENSE). Posts belong to the people who made them.
