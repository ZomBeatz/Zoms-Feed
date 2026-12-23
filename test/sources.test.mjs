import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HELP, KINDS, SUGGESTED, TOPICS, download, guesses, parse, posts, profile, traits } from '../server/sources.mjs';
import { parseFeed } from '../server/services/feeds.mjs';
import { lemmyPost, mastoPost, mbinPost } from '../server/services/fediverse.mjs';
import { bskyPost } from '../server/services/bluesky.mjs';
import { entity, plain } from '../server/services/common.mjs';
import { isPublicIP, sniff, get } from '../server/net.mjs';

const kind = s => { const r = parse(s); return `${r.type} ${r.ref}`; };
test('pasted links and names are understood', () => {
  for (const [s, want] of Object.entries({
    '@Maya.bsky.social': 'bluesky maya.bsky.social', 'https://bsky.app/profile/bsky.app': 'bluesky bsky.app',
    'https://bsky.app/profile/did:plc:abc/feed/whats-hot': 'bluesky-feed did:plc:abc|whats-hot', 'https://bsky.app/profile/a.b/lists/xyz': 'bluesky-list a.b|xyz', 'https://bsky.app/starter-pack/a.b/xyz': 'bluesky-list a.b|xyz|pack',
    'c/memes@lemmy.world': 'lemmy lemmy.world|memes', '!memes@lemmy.ml': 'lemmy lemmy.ml|memes', 'https://lemmy.world/c/memes': 'lemmy lemmy.world|memes', 'https://lemmy.world/c/memes@lemmy.ml': 'lemmy lemmy.world|memes@lemmy.ml', 'https://fedia.io/m/memes': 'lemmy fedia.io|memes',
    '#catsofmastodon@mastodon.social': 'mastodon-tag mastodon.social|catsofmastodon', '#memes': 'mastodon-tag mastodon.social|memes', 'https://mastodon.social/tags/memes': 'mastodon-tag mastodon.social|memes',
    '@Gargron@mastodon.social': 'mastodon mastodon.social|Gargron', 'https://mastodon.social/@Gargron': 'mastodon mastodon.social|Gargron', 'https://www.threads.com/@zuck': 'mastodon threads.net|zuck', 'popular@mastodon.social': 'mastodon-trends mastodon.social',
    'memes.tumblr.com': 'tumblr memes', 'https://www.tumblr.com/memes': 'tumblr memes', 'https://www.pinterest.com/name/my-board/': 'pinterest name|my-board', 'https://uk.pinterest.com/name/': 'pinterest name|',
    'https://www.flickr.com/photos/tags/capybara': 'flickr-tag capybara', 'https://www.deviantart.com/tag/cats': 'deviantart tag|cats', 'https://www.artstation.com/someone': 'artstation someone', 'https://odysee.com/@name:1': 'odysee @name:1',
    'coub: cats': 'coub-tag cats', 'https://coub.com/tags/funny%20cats': 'coub-tag funny cats', 'https://www.are.na/name/my-board': 'arena my-board', 'wild: Capybara': 'inaturalist capybara', 'space: nebula': 'nasa nebula', 'pictures of: frogs': 'openverse frogs', 'commons: frogs': 'commons frogs', 'art: cats': 'museum cats',
    'random: bunny': 'animals bunnies', 'random dogs': 'animals dogs', 'random: funny cats': 'animals funny cats', 'random: xkcd': 'xkcd all', 'dad jokes': 'dadjokes all', 'peertube: cat': 'peertube-search cat',
    'https://xkcd.com/': 'rss https://xkcd.com/', 'example.com/feed': 'rss https://example.com/feed', 'https://medium.com/@name': 'rss https://medium.com/feed/@name', 'http://example.com/feed': 'rss https://example.com/feed',
  })) assert.equal(kind(s), want, s);
  assert.equal(parse('~/Pictures/Memes').type, 'folder');
  assert.deepEqual(guesses('xkcd.com').map(g => g.type), ['bluesky', 'rss'], 'a bare name could be a Bluesky account or a website');
});

test('every suggestion and example is something it can read', () => {
  for (const x of SUGGESTED) { assert.ok(parse(x.input), x.input); assert.ok(TOPICS[x.topic], x.input); assert.ok(x.name && x.note); }
  for (const [what] of HELP) if (!/…/.test(what)) assert.ok(parse(what), what);
  for (const t of Object.keys(TOPICS)) assert.ok(SUGGESTED.some(x => x.topic === t), t);
  assert.ok(Object.values(KINDS).every(Boolean));
  assert.equal(traits({ type: 'lemmy', sort: 'new' }).ranked, false); assert.equal(traits({ type: 'lemmy' }).ranked, true); assert.equal(traits({ type: 'gone' }).ranked, false);
});

test('sites that need a sign-in are refused with a clear reason', () => {
  assert.throws(() => parse('https://www.reddit.com/r/memes'), /Reddit/);
  assert.throws(() => parse('r/memes'), /Reddit/);
  for (const s of ['https://www.instagram.com/someone', 'https://x.com/someone', 'tiktok.com/@someone', 'https://9gag.com/funny', 'https://www.youtube.com/@someone']) assert.throws(() => parse(s), /sign in|YouTube/, s);
  assert.throws(() => parse('not a handle!!'), /search/);
  assert.throws(() => parse(''), /Paste/);
  assert.throws(() => parse('c/../../etc@lemmy.world'));
});

test('addresses on your own network are refused', async () => {
  for (const ip of ['127.0.0.1', '10.0.0.5', '192.168.1.1', '172.16.0.1', '169.254.169.254', '0.0.0.0', '224.0.0.1', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:192.168.0.1', '::ffff:7f00:1', '64:ff9b::7f00:1', '2002:7f00:1::', '100.64.0.1', '192.0.2.1', '192.0.0.8']) assert.equal(isPublicIP(ip), false, ip);
  for (const ip of ['1.1.1.1', '8.8.8.8', '192.0.77.3', '172.32.0.1', '2606:4700:4700::1111']) assert.equal(isPublicIP(ip), true, ip);
  await assert.rejects(get('https://127.0.0.1/'), /private network/);
  await assert.rejects(get('https://[::1]/'), /private network/);
  await assert.rejects(get('https://2130706433/'), /private network/, 'other ways to write 127.0.0.1');
  await assert.rejects(get('https://user:pass@example.com/'), /name or password/);
  await assert.rejects(get('http://example.com/'), /https/); await assert.rejects(get('ftp://example.com/'), /https/);
});

test('files are recognized by their bytes, not their name', () => {
  assert.equal(sniff(Buffer.from('ffd8ffe000', 'hex')).ext, 'jpg');
  assert.equal(sniff(Buffer.from('474946383961', 'hex')).ext, 'gif');
  assert.equal(sniff(Buffer.from('000000206674797069736f6d', 'hex')).kind, 'video');
  for (const s of ['<svg>', '<html>', '', '\0\0\0 ftypheic']) assert.equal(sniff(Buffer.from(s)), null);
});

test('RSS, Atom and Tumblr feeds turn into posts with pictures', () => {
  const feed = `<rss><channel><title>T</title><item><title>Cat &amp; box</title><link>https://ex.com/1</link><guid>1</guid><pubDate>Tue, 15 Dec 2026 10:00:00 GMT</pubDate>
    <description>&lt;p&gt;Look&lt;/p&gt;&lt;img src="https://ex.com/small.jpg" srcset="https://ex.com/small.jpg 100w, https://ex.com/big.jpg 1280w" alt="a cat"&gt;</description><category>funny</category></item>
    <item><title>No picture</title><link>https://ex.com/2</link></item>
    <item><title>Spicy</title><enclosure url="https://ex.com/v.mp4" type="video/mp4"/><category>NSFW</category></item>
    <item><title>Sneaky</title><description>&lt;img src="http://ex.com/plain.jpg"&gt;&lt;img src="javascript:alert(1)"&gt;&lt;img src="file:///etc/passwd"&gt;&lt;img src="https://ex.com/dot.gif" width="1"&gt;</description></item>
    <item><title>Pin</title><description>&lt;img src="https://i.pinimg.com/236x/ab/c.jpg"&gt;</description></item>
    <item><title>Twice</title><media:content url="https://ex.com/one-300x200.jpg" medium="image"/><description>&lt;img src="https://ex.com/one.jpg"&gt;</description></item></channel></rss>`;
  const [a, b, c, d, e, f] = parseFeed(feed, 'https://ex.com/');
  assert.equal(a.media[0].url, 'https://ex.com/big.jpg'); assert.equal(a.media[0].alt, 'a cat'); assert.match(a.text, /^Cat & box/); assert.equal(a.at, Math.min(Date.now(), Date.parse('2026-12-15T10:00:00Z')));
  assert.equal(b.media.length, 0); assert.equal(c.media[0].kind, 'video'); assert.equal(c.nsfw, true);
  assert.deepEqual(d.media.map(m => m.url), ['https://ex.com/plain.jpg'], 'read over https instead, and never anything else');
  assert.deepEqual([e.media[0].url, e.media[0].backup], ['https://i.pinimg.com/736x/ab/c.jpg', 'https://i.pinimg.com/236x/ab/c.jpg']);
  assert.equal(f.media.length, 1, 'the same picture in two sizes counts once');
  const same = [1, 2, 3, 4].map(n => `<item><title>Comic ${n}</title><guid>${n}</guid><description>Support us!&lt;br&gt;Words ${n}</description></item>`).join('');
  assert.equal(parseFeed(`<rss>${same}</rss>`, 'https://ex.com/')[0].text, 'Comic 1\nWords 1', 'a line under every post goes');
  const atom = `<feed><entry><title>A</title><link rel="self" href="https://ex.com/self"/><link href="https://ex.com/a"/><id>x</id><updated>2026-12-15T10:00:00Z</updated><content type="html">&lt;img src="/rel.png"&gt;</content></entry></feed>`;
  const [x] = parseFeed(atom, 'https://ex.com/'); assert.equal(x.media[0].url, 'https://ex.com/rel.png'); assert.equal(x.link, 'https://ex.com/a');
  assert.equal(plain('<p>Hi&nbsp;<b>there</b></p><i>x</i><script>bad()</script>'), 'Hi there\nx');
  assert.equal(entity('caf&eacute; &#8364;5 &#x1F600; &hellip; &nope; &#99999999;').replace(/ +$/, ''), 'café €5 😀 … &nope; &#99999999;');
});

test('posts from each network come out in one shape', () => {
  const l = lemmyPost({ post: { id: 1, name: 'Title', url: 'https://a.b/x.gifv', ap_id: 'https://a.b/post/1', body: '![more](https://a.b/y.png)', published: '2026-12-01T00:00:00Z' }, counts: { score: 9 }, creator: { name: 'zed' }, community: { nsfw: true } }, 'a.b');
  assert.deepEqual([l.text, l.score, l.nsfw, l.author, l.media.map(m => m.kind + m.url)], ['Title', 9, true, 'zed', ['videohttps://a.b/x.mp4', 'imagehttps://a.b/y.png']]);
  assert.equal(lemmyPost({ post: { id: 1, name: 'Rules', featured_community: true } }, 'a.b').skip, true);
  const k = (more = {}) => mbinPost({ entryId: 1, apId: 'https://a.b/post/1', title: 'Title', url: null, image: { storageUrl: 'https://a.b/x.png', altText: null, width: 5, height: 6 }, favourites: 4, uv: 1, createdAt: '2026-12-01', user: { title: 'Zed' }, ...more });
  assert.deepEqual([k().text, k().score, k().author, k().media[0].url, k().media[0].w], ['Title', 5, 'Zed', 'https://a.b/x.png', 5]);
  assert.equal(k({ url: 'https://news.example/story' }).media.length, 0, 'a news story’s thumbnail isn’t a meme'); assert.equal(k({ isPinned: true }).skip, true);
  const m = mastoPost({ uri: 'u', created_at: '2026-12-01', content: '<p>Hi</p>', media_attachments: [{ type: 'gifv', url: 'https://a.b/1.mp4' }, { type: 'audio', url: 'https://a.b/1.mp3' }], account: { display_name: ':blob: Ann' }, favourites_count: 2, reblogs_count: 3 });
  assert.deepEqual([m.text, m.media.length, m.media[0].loop, m.author, m.score], ['Hi', 1, true, 'Ann', 5]);
  const b = (more = {}, author = {}) => bskyPost({ uri: 'at://d/p/1', indexedAt: '2026-12-01', record: { text: 'yo' }, author: { did: 'did:plc:x', handle: 'a.b', ...author }, embed: { $type: 'app.bsky.embed.video#view', cid: 'bafy', playlist: 'x' }, ...more });
  assert.equal(b().media[0].url, 'bluesky-video:did:plc:x/bafy'); assert.equal(b({ labels: [{ val: 'porn' }] }).nsfw, true);
  assert.equal(b({}, { labels: [{ val: '!no-unauthenticated' }] }).skip, true, 'people who ask not to be shown to strangers aren’t');
});

test('a folder is read, inside folders too, and nothing outside it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zf-folder-')); fs.mkdirSync(path.join(dir, 'more')); fs.mkdirSync(path.join(dir, '.hidden'));
  const gif = Buffer.from('4749463839610100010000', 'hex');
  for (const f of ['a.gif', 'more/b_c.gif', '.hidden/d.gif', 'notes.txt']) fs.writeFileSync(path.join(dir, f), gif);
  const p = await profile(dir), list = await posts(p); assert.equal(p.type, 'folder'); assert.equal(list.length, 2);
  assert.ok(list.some(x => x.media[0].alt === 'b c')); assert.equal((await download(list[0].media[0].url, { local: true })).ext, 'gif');
  await assert.rejects(profile(path.join(dir, 'nope')), /Can’t find/);
});

test('a website can’t make Zom’s Feed read files on this computer', async () => {
  assert.deepEqual(await download('file:/etc/hostname'), { skip: true });
  assert.deepEqual(await download('file:/etc/hostname', { local: false }), { skip: true });
  assert.deepEqual(await download('file:/etc/hostname', { local: true }), { skip: true }, 'and only pictures and videos at that');
});
