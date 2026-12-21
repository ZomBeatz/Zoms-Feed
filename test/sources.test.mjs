import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, parseFeed, plain } from '../server/sources.mjs';
import { isPublicIP, sniff, get } from '../server/net.mjs';

test('pasted links and names are understood', () => {
  const t = s => { const r = parse(s); return `${r.type} ${r.ref}`; };
  assert.equal(t('@Maya.bsky.social'), 'bluesky maya.bsky.social');
  assert.equal(t('https://bsky.app/profile/bsky.app'), 'bluesky bsky.app');
  assert.equal(t('https://bsky.app/profile/did:plc:abc/feed/whats-hot'), 'bluesky-feed did:plc:abc|whats-hot');
  assert.equal(t('c/memes@lemmy.world'), 'lemmy lemmy.world|memes');
  assert.equal(t('!memes@lemmy.ml'), 'lemmy lemmy.ml|memes');
  assert.equal(t('https://lemmy.world/c/memes'), 'lemmy lemmy.world|memes');
  assert.equal(t('https://lemmy.world/c/memes@lemmy.ml'), 'lemmy lemmy.world|memes@lemmy.ml');
  assert.equal(t('#catsofmastodon@mastodon.social'), 'mastodon-tag mastodon.social|catsofmastodon');
  assert.equal(t('#memes'), 'mastodon-tag mastodon.social|memes');
  assert.equal(t('https://mastodon.social/tags/memes'), 'mastodon-tag mastodon.social|memes');
  assert.equal(t('@Gargron@mastodon.social'), 'mastodon mastodon.social|Gargron');
  assert.equal(t('https://mastodon.social/@Gargron'), 'mastodon mastodon.social|Gargron');
  assert.equal(t('memes.tumblr.com'), 'tumblr memes');
  assert.equal(t('https://www.tumblr.com/memes'), 'tumblr memes');
  assert.equal(t('https://xkcd.com/'), 'rss https://xkcd.com/');
  assert.equal(parse('~/Pictures/Memes').type, 'folder');
});

test('sites that need a sign-in are refused with a clear reason', () => {
  assert.throws(() => parse('https://www.reddit.com/r/memes'), /Reddit/);
  assert.throws(() => parse('r/memes'), /Reddit/);
  assert.throws(() => parse('https://www.instagram.com/someone'), /sign in/);
  assert.throws(() => parse('http://example.com/feed'), /https/);
  assert.throws(() => parse('not a handle!!'), /doesn’t look like/);
  assert.throws(() => parse('c/../../etc@lemmy.world'));
});

test('addresses on your own network are refused', async () => {
  for (const ip of ['127.0.0.1', '10.0.0.5', '192.168.1.1', '172.16.0.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:192.168.0.1', '100.64.0.1', '192.0.2.1', '192.0.0.8']) assert.equal(isPublicIP(ip), false, ip);
  for (const ip of ['1.1.1.1', '8.8.8.8', '192.0.77.3', '2606:4700:4700::1111']) assert.equal(isPublicIP(ip), true, ip);
  await assert.rejects(get('https://127.0.0.1/'), /private network/);
  await assert.rejects(get('https://user:pass@example.com/'), /name or password/);
  await assert.rejects(get('ftp://example.com/'), /https/);
});

test('files are recognized by their bytes, not their name', () => {
  assert.equal(sniff(Buffer.from('ffd8ffe000', 'hex')).ext, 'jpg');
  assert.equal(sniff(Buffer.from('474946383961', 'hex')).ext, 'gif');
  assert.equal(sniff(Buffer.from('000000206674797069736f6d', 'hex')).kind, 'video');
  assert.equal(sniff(Buffer.from('<svg>')), null);
  assert.equal(sniff(Buffer.from('<html>')), null);
});

test('RSS, Atom and Tumblr feeds turn into posts with pictures', () => {
  const rss = `<rss><channel><title>T</title><item><title>Cat &amp; box</title><link>https://ex.com/1</link><guid>1</guid><pubDate>Tue, 15 Dec 2026 10:00:00 GMT</pubDate>
    <description>&lt;p&gt;Look&lt;/p&gt;&lt;img src="https://ex.com/small.jpg" srcset="https://ex.com/small.jpg 100w, https://ex.com/big.jpg 1280w" alt="a cat"&gt;</description><category>funny</category></item>
    <item><title>No picture</title><link>https://ex.com/2</link></item>
    <item><title>Spicy</title><enclosure url="https://ex.com/v.mp4" type="video/mp4"/><category>NSFW</category></item>
    <item><title>Sneaky</title><description>&lt;img src="http://ex.com/plain.jpg"&gt;&lt;img src="javascript:alert(1)"&gt;</description></item></channel></rss>`;
  const [a, b, c, d] = parseFeed(rss, 'https://ex.com/');
  assert.equal(a.media[0].url, 'https://ex.com/big.jpg');
  assert.equal(a.media[0].alt, 'a cat');
  assert.match(a.text, /^Cat & box/);
  assert.equal(a.at, Date.parse('2026-12-15T10:00:00Z'));
  assert.equal(b.media.length, 0);
  assert.equal(c.media[0].kind, 'video'); assert.equal(c.nsfw, true);
  assert.equal(d.media.length, 0, 'only https pictures are kept');
  const atom = `<feed><entry><title>A</title><link href="https://ex.com/a"/><id>x</id><updated>2026-12-15T10:00:00Z</updated><content type="html">&lt;img src="/rel.png"&gt;</content></entry></feed>`;
  assert.equal(parseFeed(atom, 'https://ex.com/')[0].media[0].url, 'https://ex.com/rel.png');
  assert.equal(plain('<p>Hi&nbsp;<b>there</b></p><i>x</i>'), 'Hi there\nx');
});

test('a website can’t make Zom’s Feed read files on this computer', async () => {
  const { download } = await import('../server/sources.mjs');
  assert.equal(await download('file:/etc/hostname'), null);
  assert.equal(await download('file:/etc/hostname', { local: false }), null);
});
