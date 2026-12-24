// The front door to every service. Works out what was pasted, looks sources up, searches for new ones,
// and reads posts. Each service lives in services/, and services/common.mjs explains how to add one.
// They only read public posts, and they all go online through net.mjs.
import fs from 'node:fs';
import { isIP } from 'node:net';
import * as net from './net.mjs';
import bluesky, { videoAddress } from './services/bluesky.mjs';
import fediverse, { peertubeAddress } from './services/fediverse.mjs';
import feeds from './services/feeds.mjs';
import collections from './services/collections.mjs';
import folder from './services/folder.mjs';
import { entity, noCodes } from './services/common.mjs';
import { never, racy, tooYoung } from './grown.mjs';

const { userError } = net;
export const { sniff, trust } = net;
// Everything comes over https, or from a bridge you added yourself in Settings.
const okUrl = u => /^https:\/\//i.test(u || '') || net.isTrusted(u);
const secure = s => net.isTrusted(s) ? s : s.replace(/^http:/i, 'https:');
const all = [...folder, ...bluesky.filter(t => !t.last), ...collections, ...feeds.filter(t => !t.last), ...fediverse, ...bluesky.filter(t => t.last), ...feeds.filter(t => t.last)];
const TYPES = Object.fromEntries(all.map(t => [t.type, t]));
const kind = type => TYPES[type] || (() => { throw userError('Zom’s Feed doesn’t know that kind of source.'); })();

export const KINDS = Object.fromEntries(all.map(t => [t.type, t.label]));
// The ones people know best come first.
const KNOWN = ['bluesky', 'lemmy', 'mastodon-tag', 'mastodon', 'rss', 'tumblr', 'pinterest', 'folder', 'animals', 'coub-tag', 'mastodon-trends', 'deviantart', 'artstation', 'flickr-tag'], place = t => (KNOWN.indexOf(t.type) + 1) || 99;
export const HELP = all.filter(t => t.help).sort((a, b) => place(a) - place(b)).map(t => t.help);
// What the rest of the app needs to know about a source's type.
export const traits = c => { const t = TYPES[c.type] || {}; return { sorts: t.sorts || null, likes: !!t.likes, ageless: !!t.ageless, ranked: !!(t.ageless || t.ranked?.(c.sort || 'hot')) }; };

// Places that only show posts to people or apps that sign in. Zom's Feed never signs in, so it leaves them alone.
const SHUT = [
  [/^(https?:\/\/)?((www|old|new|m)\.)?(reddit\.com|redd\.it)\/|^\/?r\/\w+$/i, 'Reddit only shows posts to apps that sign in, so Zom’s Feed can’t read it directly. Lemmy has many of the same communities: search for the subject below.'],
  [/^(https?:\/\/)?(www\.|m\.|mobile\.)?(instagram|tiktok|x|twitter|facebook|fb|9gag|ifunny|imgur|snapchat|linkedin|discord|giphy|tenor)\.(com|net|co|gg)(\/|$)/i, 'That site only shows posts to people or apps that sign in, so Zom’s Feed can’t read it directly. If you run a feed bridge like RSSHub or RSS-Bridge on your own server, add it in Settings, then paste the feed link it makes for that account.'],
  [/^(https?:\/\/)?(www\.|m\.)?(youtube\.com|youtu\.be)\//i, 'YouTube doesn’t let other apps play its videos outside its own player, so Zom’s Feed can’t follow it. PeerTube and Odysee work.'],
];
// Every type that could be what was pasted, best guess first.
export function guesses(input) {
  const s = String(input || '').trim();
  if (!s) throw userError('Paste a link, handle or name.');
  // A feed from your own bridge may be plain http, on your own network.
  if (/^https?:\/\//i.test(s) && net.isTrusted(s)) return [{ type: 'rss', ref: s }];
  for (const [rx, why] of SHUT) if (rx.test(s)) throw userError(why);
  const ip = (s.match(/^https?:\/\/\[?([\d.]+|[\da-f:]+)\]?(?::\d+)?(?:\/|$)/i) || [])[1];
  if (ip && isIP(ip) && !net.isPublicIP(ip)) throw userError('That address is on your own network. If it’s a feed bridge you run, add it in Settings first, under Feed bridges.');
  if (/^http:\/\//i.test(s)) return guesses(secure(s));
  const out = all.map(t => ({ type: t.type, ref: t.match(s) })).filter(g => g.ref);
  if (!out.length) throw userError(/\s/.test(s) || !/[./@#:]/.test(s) ? 'That isn’t a link or a handle. Use the search to look for a word.' : 'Zom’s Feed doesn’t know that one. Try a link, a handle, or the search.');
  return out;
}
export const parse = input => guesses(input)[0];

// Looks a source up before following it: is it real, what's it called, what's its web page?
export async function profile(input) {
  let first;
  for (const g of typeof input === 'string' ? guesses(input) : [input]) {
    try { const p = await kind(g.type).profile(g.ref); const name = noCodes(p.name).slice(0, 80) || p.handle || 'Untitled'; return { type: g.type, ref: g.ref, warn: '', ...p, name, adult: !!p.adult || racy(name) || GROWN.has(input) || GROWN.has(p.ref) }; }
    catch (e) { first ||= e; if (!e.user || e.net && !/find that site/.test(e.message)) break; }
  }
  throw first;
}

// Recent posts with pictures or videos. Ranked lists (by popularity or by how well they match) keep
// their order, others come oldest first.
export async function posts(src, opt = {}) {
  const t = kind(src.type), list = (await t.posts(src.ref, { sort: src.sort, ...opt })).filter(p => p && !p.skip);
  const ok = src.type === 'folder' ? u => u.startsWith('file:') : u => okUrl(u) || /^(bluesky-video:did:|peertube:)/i.test(u);
  for (const p of list) p.media = p.media.filter(m => ok(m.url));
  const good = list.filter(p => p.media.length);
  return traits(src).ranked ? good : good.sort((a, b) => a.at - b.at);
}

// Gets one picture or video. See net.mjs for what the answers mean.
export async function download(url, opt = {}) {
  // Files on this computer are only ever read for a folder you added yourself. A website can't
  // point Zom's Feed at your files, because everything it sends must be an https address.
  if (url.startsWith('file:')) {
    if (!opt.local) return { skip: true };
    try { const buf = fs.readFileSync(url.slice(5)), t = net.sniff(buf); return t ? { buf, ...t } : { skip: true }; } catch { return null; }
  }
  try {
    if (url.startsWith('bluesky-video:')) url = await videoAddress(url.slice(14));
    else if (url.startsWith('peertube:')) url = await peertubeAddress(url.slice(9), opt.video || 40e6);
  } catch (e) { return e.net || e.status >= 500 || e.status === 429 ? null : { skip: true }; }
  const got = await net.media(url, opt);
  return (!got || got.skip) && opt.backup && opt.backup !== url && okUrl(opt.backup) ? await net.media(opt.backup, opt) || got : got;
}

// A picture or video from a link, to send to someone yourself. Web pages work when they name a picture of their own.
export async function fromLink(input, { video = 40e6 } = {}) {
  const url = secure(String(input || '').trim());
  for (const [rx, why] of SHUT) if (rx.test(url)) throw userError(why.split(', so ')[0] + '. Save the picture yourself and send the file instead.');
  if (!okUrl(url)) throw userError('Paste the full address of a picture, a video or a web page.');
  const r = await net.get(url, { max: Math.max(video, 12e6), deadline: Date.now() + 120e3 }); if (!r) throw userError('That file is too big.');
  const t = net.sniff(r.buf); if (t) return { buf: r.buf, ...t, link: '' };
  const html = r.buf.subarray(0, 2e6).toString('utf8'), meta = {};
  for (const m of html.match(/<meta\b[^>]*>/gi) || []) { const k = (m.match(/(?:property|name)=["']([^"']+)["']/i) || [])[1], v = (m.match(/content=(?:"([^"]*)"|'([^']*)')/i) || []).slice(1).find(Boolean); if (k && v) meta[k.toLowerCase()] ||= entity(v); }
  for (const u of [meta['og:video:secure_url'], meta['og:video:url'], meta['og:video'], meta['og:image:secure_url'], meta['og:image'], meta['twitter:image']].filter(Boolean)) {
    let full; try { full = secure(new URL(u, r.url).href); } catch { continue; }
    const g = await net.media(full, { video }); if (g?.buf) return { ...g, link: r.url, text: (meta['og:title'] || '').slice(0, 200) };
  }
  throw userError('There’s no picture or video at that address that Zom’s Feed can use.');
}

// Looks for sources about a word, everywhere that can be searched. One slow or broken site doesn't stop the others.
// With `adult` it also asks for the adult side of a subject, where a service has one.
export async function find(q, { adult = false } = {}) {
  q = String(q || '').trim().replace(/^#/, '').slice(0, 60);
  if (q.length < 2) throw userError('Type at least two letters.');
  if (never(q)) throw userError('Zom’s Feed doesn’t look for that.');
  if (tooYoung(q)) adult = false;
  // Most communities are named for the subject, so “programmer memes” also looks for “programmer”.
  const bare = q.replace(/\b(funny|cute|memes?|jokes?|pics?|pictures?|photos?|videos?|gifs?)\b/gi, ' ').replace(/\s+/g, ' ').trim(), ways = bare.length > 2 && bare !== q ? [q, bare] : [q];
  const lists = await Promise.all(all.filter(t => t.find).flatMap(t => [...ways, ...(adult && t.racy && !racy(q) ? [ways.at(-1) + ' nsfw'] : [])].map(w => Promise.race([t.find(w), new Promise(r => setTimeout(r, 12000, []))]).catch(() => []))));
  const met = new Set(), found = lists.flatMap(l => l.slice(0, 8)).filter(f => !met.has(f.input) && met.add(f.input)).map(f => ({ ...f, name: noCodes(f.name).slice(0, 80) || f.input, note: noCodes(f.note).slice(0, 140), adult: !!f.adult || racy(f.name + ' ' + f.note) })).filter(f => !never(f.name + ' ' + f.note) && !(f.adult && (tooYoung(q) || tooYoung(f.name + ' ' + f.note))));
  // Names with the word in them go first, and services take turns so one doesn't fill the list.
  const nth = new Map(), low = (ways[1] || q).toLowerCase();
  const order = found.map(f => { const miss = (f.name + f.input).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').includes(low.replace(/[^\p{L}\p{N}]/gu, '')) ? 0 : 1, k = f.where + miss, n = nth.get(k) || 0; nth.set(k, n + 1); return { f, rank: miss * 100 + n }; });
  found.splice(0, found.length, ...order.sort((a, b) => a.rank - b.rank).map(o => o.f));
  const word = low, made = [['coub', 'Coub clips', 'Short looping clips'], ['wild', 'Wild animals', 'If it’s an animal or a plant'], ['pictures', 'Openverse', 'Free to use pictures'], ['commons', 'Wikimedia Commons', 'Wikipedia’s picture library'], ['art', 'Museum art', 'Paintings and old things'], ['flickr', 'Flickr', 'Photos people tagged with it'], ['peertube', 'PeerTube', 'Short videos'], ['space', 'NASA', 'If it’s something in space']];
  return { found, more: made.map(([k, where, note]) => ({ input: `${k}: ${word}`, name: `${where}: ${word}`, where, note, open: true })) };
}

// Places worth trying. All of them work without signing in. `kid` marks the ones that suit children best,
// and even then a Curated feed still waits for your OK.
const add = (topic, where, list) => list.map(([input, name, note, kid = false]) => ({ topic, where, input, name, note, kid }));
export const TOPICS = { memes: 'Memes', cats: 'Cats', dogs: 'Dogs', animals: 'Animals', comics: 'Comics', wholesome: 'Wholesome', clips: 'Clips', tech: 'Tech jokes', space: 'Space and photos', art: 'Art', adult: '18+' };
export const SUGGESTED = [
  ...add('memes', 'Lemmy', [['c/memes@lemmy.world', 'Memes', 'The biggest one. No politics allowed there.'], ['c/memes@lemmy.ml', 'Memes (lemmy.ml)', 'Another big general one.'], ['c/lemmyshitpost@lemmy.world', 'Shitpost', 'Sillier and ruder.']]),
  ...add('memes', 'Tumblr', [['memes.tumblr.com', 'Memes & Feels', 'Humor and internet culture.']]),
  ...add('memes', 'Fediverse', [['#memes', '#memes', 'Anything tagged memes on Mastodon.'], ['popular@mastodon.social', 'Popular on Mastodon', 'The most shared pictures today, any subject.']]),
  ...add('cats', 'Fediverse', [['#catsofmastodon', 'Cats of Mastodon', 'Cat pictures, all day.', true]]),
  ...add('cats', 'cataas.com', [['random: funny cats', 'Funny cats', 'Funny cat pictures and GIFs.', true]]),
  ...add('cats', 'http.cat', [['random: http cats', 'HTTP cats', 'Every web error, acted out by a cat.', true]]),
  ...add('cats', 'Lemmy', [['c/cat@lemmy.world', 'Cat', 'A big cat community.', true]]),
  ...add('dogs', 'Fediverse', [['#dogsofmastodon', 'Dogs of Mastodon', 'Dog pictures, all day.', true]]),
  ...add('dogs', 'dog.ceo', [['random: dogs', 'Random dogs', 'Every kind of dog.', true]]),
  ...add('animals', 'iNaturalist', [['wild: capybara', 'Capybaras', 'Met in the wild.', true], ['wild: red panda', 'Red pandas', 'Met in the wild.', true]]),
  ...add('animals', 'capy.lol', [['random: capybaras', 'Random capybaras', 'Nothing bothers them.', true]]),
  ...add('animals', 'bunnies.io', [['random: bunnies', 'Bunny loops', 'Short silent clips of bunnies.', true]]),
  ...add('animals', 'random-d.uk', [['random: ducks', 'Random ducks', 'Quack.', true]]),
  ...add('animals', 'randomfox.ca', [['random: foxes', 'Random foxes', 'So many foxes.', true]]),
  ...add('comics', 'Website', [['https://xkcd.com/atom.xml', 'xkcd', 'Science, math and stick figures.'], ['https://www.smbc-comics.com/comic/rss', 'SMBC', 'Smart and a bit rude.'], ['https://poorlydrawnlines.com/feed/', 'Poorly Drawn Lines', 'Cute and strange.'], ['https://warandpeas.com/feed/', 'War and Peas', 'Dark and funny.']]),
  ...add('comics', 'xkcd', [['random: xkcd', 'xkcd archive', 'A few old ones each time.']]),
  ...add('wholesome', 'icanhazdadjoke.com', [['dad jokes', 'Dad jokes', 'You’ve been warned.', true]]),
  ...add('wholesome', 'Lemmy', [['c/wholesomememes@lemmy.world', 'Wholesome memes', 'Memes that are nice to people.', true], ['c/aww@lemmy.ml', 'Aww', 'Cute things.', true]]),
  ...add('clips', 'Coub', [['coub: cats', 'Cat clips', 'Short looping clips with sound.'], ['coub: funny', 'Funny clips', 'Short looping clips with sound.']]),
  ...add('tech', 'Lemmy', [['c/programmer_humor@programming.dev', 'Programmer humor', 'Jokes about code.', true]]),
  ...add('tech', 'Website', [['https://turnoff.us/feed.xml', 'turnoff.us', 'Comics about Linux and code.', true]]),
  ...add('space', 'NASA', [['space: nebula', 'Nebulas', 'Space pictures from NASA.', true]]),
  ...add('space', 'Wikimedia', [['https://commons.wikimedia.org/w/api.php?action=featuredfeed&feed=potd&feedformat=rss&language=en', 'Picture of the day', 'One great photo every day.', true]]),
  ...add('art', 'Museums', [['art: cats', 'Cats in art', 'Old paintings and statues of cats.', true]]),
  ...add('art', 'DeviantArt', [['https://www.deviantart.com/tag/fanart', 'Fan art', 'New fan art.']]),
  ...add('art', 'ArtStation', [['https://www.artstation.com/artwork.rss', 'ArtStation', 'What professional artists made today.']]),
  // Only offered to people who turned adult posts on.
  ...add('adult', 'Bluesky feed', [
    ['at://did:plc:ylm5bw5b3wspfxulgzzty65e/app.bsky.feed.generator/aaac7r6pj6bdq', 'NSFW Art', 'Drawings and paintings artists tag as adult.'],
    ['at://did:plc:ot3hf4ydx5jala3wjfvvsjvk/app.bsky.feed.generator/aaacemh4cv5dg', 'Fine Art Nudes', 'Models and photographers, from a picked list.'],
    ['at://did:plc:wmzeru4ofgizylhac2g23ikn/app.bsky.feed.generator/aaacnyz52wdpi', 'Boudoir', 'Boudoir photography.'],
    ['at://did:plc:db645kt5coo7teuoxdjhq34x/app.bsky.feed.generator/aaamkr6xjlwb2', 'Real NSFW', 'Adult creators, posting their own.'],
    ['at://did:plc:w2h7nmirgrt4ndcjfqzongie/app.bsky.feed.generator/aaalsgnzkkjxo', 'Male Nude', 'Everything tagged malenude.'],
    ['at://did:plc:fyr64auifcmfq4x5kbidhfkf/app.bsky.feed.generator/aaadhbrjgiz4i', 'Gay NSFW', 'The most liked of the week.']]),
  ...add('adult', 'Fediverse', [['#nsfw', '#nsfw', 'Anything tagged nsfw on Mastodon.'], ['#nudeart', '#nudeart', 'Nudes in art and photos.'], ['#lingerie', '#lingerie', 'Anything tagged lingerie on Mastodon.']]),
].map(x => x.topic === 'adult' ? { ...x, adult: true } : x);
const GROWN = new Set(SUGGESTED.filter(x => x.adult).map(x => x.input));
