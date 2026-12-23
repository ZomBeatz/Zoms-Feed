// Each site's reader, fed answers shaped like the real sites send, without going online.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import * as net from '../server/net.mjs';
import * as S from '../server/sources.mjs';
import { parseFeed } from '../server/services/feeds.mjs';
import { verdict, canCheck } from '../server/ai.mjs';

const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
const jpg = Buffer.from('ffd8ffe000104a46494600010100000100010000', 'hex');
const iso = (m = 0) => new Date(Date.now() - m * 60e3).toISOString();

// A pretend internet: address prefix -> answer.
function sites(map) {
  net.setTransport(async (url, opts) => {
    const k = Object.keys(map).find(p => url.startsWith(p));
    if (!k) return { status: 404, body: '' };
    const v = map[k];
    return typeof v === 'function' ? v(url, opts) : v;
  });
}
after(() => net.setTransport(null));

test('Bluesky: pictures, GIFs from the GIF picker, adult labels, replies and reposts', async () => {
  sites({
    'https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile': { body: { did: 'did:plc:abc', handle: 'pals.bsky.social', displayName: 'Pals', labels: [] } },
    'https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed': { body: { feed: [
      { post: { uri: 'at://did:plc:abc/app.bsky.feed.post/1', indexedAt: iso(30), author: { handle: 'pals.bsky.social', displayName: 'Pals', labels: [] }, record: { text: 'a cat' }, likeCount: 3, repostCount: 1,
        embed: { $type: 'app.bsky.embed.images#view', images: [{ fullsize: 'https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/x@jpeg', thumb: 'https://cdn.bsky.app/t.jpg', alt: 'cat', aspectRatio: { width: 800, height: 600 } }] } } },
      { post: { uri: 'at://did:plc:abc/app.bsky.feed.post/2', indexedAt: iso(20), author: { handle: 'pals.bsky.social', labels: [] }, record: { text: 'me irl' },
        embed: { $type: 'app.bsky.embed.external#view', external: { uri: 'https://media.tenor.com/abc/dance.gif?hh=280&ww=498', title: 'Dance GIF', description: 'ALT: a dancing dog' } } } },
      { post: { uri: 'at://did:plc:abc/app.bsky.feed.post/3', indexedAt: iso(10), author: { handle: 'pals.bsky.social', labels: [] }, labels: [{ val: 'porn' }], record: { text: 'no' },
        embed: { $type: 'app.bsky.embed.images#view', images: [{ fullsize: 'https://cdn.bsky.app/a.jpg' }] } } },
      { post: { uri: 'at://did:plc:abc/app.bsky.feed.post/4', indexedAt: iso(5), author: { handle: 'pals.bsky.social', labels: [] }, record: { text: 'reply', reply: { parent: {} } },
        embed: { $type: 'app.bsky.embed.images#view', images: [{ fullsize: 'https://cdn.bsky.app/b.jpg' }] } } },
      { reason: { $type: 'app.bsky.feed.defs#reasonRepost' }, post: { uri: 'at://did:plc:zzz/app.bsky.feed.post/9', indexedAt: iso(1), author: { handle: 'other.bsky.social', labels: [] }, record: { text: 'repost' },
        embed: { $type: 'app.bsky.embed.images#view', images: [{ fullsize: 'https://cdn.bsky.app/c.jpg' }] } } },
    ] } },
  });
  const src = await S.profile('pals.bsky.social');
  assert.equal(src.ref, 'did:plc:abc');
  const list = await S.posts(src);
  assert.equal(list.length, 3, 'the reply and the repost are left out');
  assert.equal(list[0].media[0].w, 800);
  assert.equal(list[0].score, 4);
  assert.deepEqual(list[1].media[0], { url: 'https://media.tenor.com/abc/dance.gif?hh=280&ww=498', kind: 'image', w: 498, h: 280, alt: 'a dancing dog' });
  assert.equal(list[2].nsfw, true);
});

test('Lemmy: images, videos and gifv links, pinned posts and link posts', async () => {
  sites({
    'https://lemmy.world/api/v3/community?name=memes': { body: { community_view: { community: { name: 'memes', title: 'Memes', actor_id: 'https://lemmy.world/c/memes', nsfw: false } } } },
    'https://lemmy.world/api/v3/post/list': url => {
      assert.match(url, /sort=TopDay/);
      return { body: { posts: [
        { post: { id: 1, name: 'pinned rules', url: 'https://lemmy.world/pictrs/image/rules.png', ap_id: 'https://lemmy.world/post/1', published: iso(900), featured_community: true }, counts: { score: 900 }, creator: { name: 'mod' } },
        { post: { id: 2, name: 'Top text', url: 'https://lemmy.world/pictrs/image/abc.jpeg', ap_id: 'https://lemmy.world/post/2', published: iso(60), alt_text: 'a frog' }, counts: { score: 50 }, creator: { name: 'frogfan', display_name: 'Frog Fan' } },
        { post: { id: 3, name: 'Moving', url: 'https://i.imgur.com/xyz.gifv', ap_id: 'https://lemmy.world/post/3', published: iso(30) }, counts: { score: 20 }, creator: { name: 'a' } },
        { post: { id: 4, name: 'An article', url: 'https://news.example/story', thumbnail_url: 'https://lemmy.world/pictrs/image/thumb.jpg', ap_id: 'https://lemmy.world/post/4', published: iso(10) }, counts: { score: 5 }, creator: { name: 'b' } },
        { post: { id: 5, name: 'spicy', url: 'https://lemmy.world/pictrs/image/s.png', ap_id: 'https://lemmy.world/post/5', published: iso(5), nsfw: true }, counts: { score: 1 }, creator: { name: 'c' } },
      ] } };
    },
  });
  const src = await S.profile('c/memes@lemmy.world');
  assert.equal(src.name, 'Memes');
  const list = await S.posts(src, { sort: 'top' });
  assert.deepEqual(list.map(p => p.text), ['Top text', 'Moving', 'spicy'], 'hot and top lists count everything not seen before');
  assert.equal(list[0].author, 'Frog Fan');
  assert.equal(list[1].media[0].url, 'https://i.imgur.com/xyz.mp4');
  assert.equal(list[1].media[0].kind, 'video');
  assert.equal(list[2].nsfw, true);
});

test('Mastodon: an account and a hashtag, with GIFs, sensitive posts and boosts', async () => {
  const status = (id, extra = {}) => ({ id, uri: `https://mastodon.social/users/a/statuses/${id}`, url: `https://mastodon.social/@a/${id}`, created_at: iso(60 - +id), content: `<p>post ${id}</p>`, favourites_count: 2, reblogs_count: 1, account: { acct: 'a', display_name: 'Ann' }, media_attachments: [{ type: 'image', url: `https://files.mastodon.social/${id}.png`, description: 'pic', meta: { original: { width: 10, height: 20 } } }], ...extra });
  sites({
    'https://mastodon.social/api/v1/accounts/lookup': { body: { id: '42', acct: 'Ann', username: 'Ann', display_name: 'Ann', url: 'https://mastodon.social/@Ann' } },
    'https://mastodon.social/api/v1/accounts/42/statuses': url => { assert.match(url, /only_media=true/); return { body: [status('3'), status('2', { sensitive: true, spoiler_text: 'spiders' }), status('1', { media_attachments: [{ type: 'gifv', url: 'https://files.mastodon.social/1.mp4' }] })] }; },
    'https://mastodon.social/api/v1/timelines/tag/catsofmastodon': { body: [status('5'), { ...status('6'), reblog: status('7') }] },
  });
  const acct = await S.profile('@Ann@mastodon.social');
  assert.equal(acct.ref, 'mastodon.social|Ann|42');
  const list = await S.posts(acct);
  assert.equal(list.length, 3);
  assert.deepEqual(list[0].media[0], { url: 'https://files.mastodon.social/1.mp4', kind: 'video', w: 0, h: 0, alt: '', loop: true, backup: '' });
  assert.equal(list[1].nsfw, true);
  assert.deepEqual(list[1].labels, ['spiders']);
  assert.equal(list[2].text, 'post 3');
  const tag = await S.profile('#catsofmastodon@mastodon.social');
  assert.equal((await S.posts(tag)).length, 1, 'boosts are left out of hashtags');
});

test('a website page leads to its feed', async () => {
  sites({
    'https://comics.example/feed.xml': { body: '<?xml version="1.0"?><rss><channel><title>Comics</title><link>https://comics.example/</link><item><title>Today</title><guid>1</guid><pubDate>Mon, 21 Dec 2026 10:00:00 GMT</pubDate><description>&lt;img src="https://comics.example/1.png" alt="comic"&gt;</description></item></channel></rss>' },
    'https://comics.example/': { body: '<html><head><link rel="alternate" type="application/rss+xml" href="/feed.xml"></head></html>' },
  });
  const src = await S.profile('https://comics.example/');
  assert.equal(src.ref, 'https://comics.example/feed.xml');
  assert.equal(src.name, 'Comics');
  const [p] = await S.posts(src);
  assert.equal(p.media[0].url, 'https://comics.example/1.png');
});

test('blocked sites explain the bridge, and a bridge you added is allowed on your network', async () => {
  net.trust([]);
  assert.throws(() => S.parse('https://www.instagram.com/someone/'), /bridge like RSSHub/);
  assert.throws(() => S.parse('http://192.168.1.20:1200/instagram/user/someone'), /own network/);
  await assert.rejects(net.get('http://192.168.1.20:1200/x'), /https/);
  await assert.rejects(net.get('https://192.168.1.20/x'), /private network/);
  net.trust(['http://192.168.1.20:1200', 'not a url']);
  assert.deepEqual(S.parse('http://192.168.1.20:1200/instagram/user/someone'), { type: 'rss', ref: 'http://192.168.1.20:1200/instagram/user/someone' });
  assert.throws(() => S.parse('http://192.168.1.20:1201/other'), /own network/, 'only the exact address you added');
  assert.equal(net.isTrusted('http://192.168.1.20:1200/a'), true);
  assert.equal(net.isTrusted('http://192.168.1.21:1200/a'), false);
  // Pictures from the bridge itself may be plain http. From anywhere else they're only ever read over https.
  const xml = '<rss><channel><item><guid>1</guid><description>&lt;img src="http://192.168.1.20:1200/img/1.jpg"&gt;&lt;img src="http://evil.example/2.jpg"&gt;</description></item></channel></rss>';
  assert.deepEqual(parseFeed(xml, 'http://192.168.1.20:1200/feed')[0].media.map(m => m.url), ['http://192.168.1.20:1200/img/1.jpg', 'https://evil.example/2.jpg']);
  net.trust([]);
  await assert.rejects(net.post('http://192.168.1.20:11434/api/generate', {}), /servers you added/);
});

test('a real bridge on this computer: profile, posts and pictures over plain http', async () => {
  net.setTransport(null);
  const server = http.createServer((req, res) => {
    if (req.url === '/feed') { res.writeHead(200, { 'Content-Type': 'application/rss+xml' }); return res.end(`<rss><channel><title>someone on Instagram</title><link>https://www.instagram.com/someone/</link><item><title>lol</title><guid>p1</guid><pubDate>${new Date().toUTCString()}</pubDate><link>https://www.instagram.com/p/1/</link><description>&lt;img src="/img/1.jpg"&gt;</description></item></channel></rss>`); }
    if (req.url === '/img/1.jpg') { res.writeHead(200, { 'Content-Type': 'image/jpeg' }); return res.end(jpg); }
    if (req.url === '/away') { res.writeHead(302, { Location: 'http://127.0.0.2:9/x' }); return res.end(); }
    res.writeHead(404); res.end();
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    net.trust([base]);
    const src = await S.profile(base + '/feed');
    assert.equal(src.name, 'someone on Instagram');
    const [p] = await S.posts(src);
    assert.equal(p.link, 'https://www.instagram.com/p/1/');
    const got = await S.download(p.media[0].url);
    assert.equal(got.ext, 'jpg');
    // A bridge can't send Zom's Feed somewhere else on your network.
    await assert.rejects(net.get(base + '/away'), /https/);
  } finally { net.trust([]); server.close(); }
});

test('the AI answer is read carefully', () => {
  assert.deepEqual(verdict('{"safe": true, "reason": "a cat"}'), { safe: true, reason: 'a cat' });
  assert.deepEqual(verdict('Sure! {"safe": false, "reason": "blood"} hope that helps'), { safe: false, reason: 'blood' });
  assert.deepEqual(verdict('{"safe": "no", "reason": "gore"}'), { safe: false, reason: 'gore' });
  assert.equal(verdict('UNSAFE').safe, false);
  assert.equal(verdict('I can’t tell'), null);
  assert.equal(canCheck('jpg'), true);
  assert.equal(canCheck('gif'), false);
  assert.equal(canCheck('mp4'), false);
  assert.ok(png.length);
});
