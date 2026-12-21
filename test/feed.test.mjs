import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../server/store.mjs';
import { Feed, dayOf, quietNow } from '../server/feed.mjs';
import { sniff } from '../server/net.mjs';

const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
function setup(posts = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zf-test-'));
  const store = openStore(dir);
  let clock = Date.parse('2026-12-15T12:00:00');
  let n = 0;
  const source = {
    sniff,
    async profile(h) { return { type: 'bluesky', ref: 'did:plc:' + h.split('.')[0], handle: h, name: h.split('.')[0], url: '' }; },
    async posts(src, since) { return posts.filter(p => p.at > since); },
    async download() { return { buf: Buffer.concat([png, Buffer.from([n++])]), ext: 'png', kind: 'image' }; },
  };
  const feed = Feed(store, source, { now: () => clock });
  return { store, feed, D: store.data, tick: h => { clock += h * 36e5; }, dir };
}
const post = (n, extra = {}) => ({ key: 'k' + n, at: Date.parse('2026-12-15T10:00:00') + n, text: 'post ' + n, media: [{ url: 'https://cdn.example/x' + n, kind: 'image', w: 1, h: 1, alt: '' }], ad: false, nsfw: false, labels: [], link: '', score: n, author: '', ...extra });
const follow = feed => feed.act('creator_add', { input: 'pals.bsky.social' });

test('everything people get posts at once, curated people wait for review', async () => {
  const { feed, D } = setup([post(1), post(2)]);
  await feed.act('person_add', { name: 'You', mode: 'open' });
  await feed.act('person_add', { name: 'Maya', mode: 'curated' });
  await follow(feed);
  const [you, maya] = D.people;
  assert.equal(D.posts.length, 2);
  assert.deepEqual(D.posts[0].ok, [you.id]);
  assert.deepEqual(D.posts[0].wait, [maya.id]);
  assert.equal(feed.state().waiting, 2);
});

test('ads and blocked words are dropped, held words wait even on auto-approve', async () => {
  const { feed, D } = setup([post(1, { ad: true }), post(2, { text: 'the dryer ate it' }), post(3), post(4, { text: 'big election news' })]);
  await feed.act('person_add', { name: 'Maya', mode: 'curated' });
  await feed.act('settings', { words: 'dryer', block: 'election' });
  await follow(feed);
  const c = D.creators[0]; c.trust = 'auto'; c.newest = 0; c.pulled = 0; D.posts = []; D.seenKeys = []; D.seenFiles = [];
  await feed.pull();
  assert.equal(D.settings.adsSkipped, 2);
  assert.equal(D.settings.blockedCount, 2);
  const dryer = D.posts.find(p => p.text.includes('dryer'));
  assert.match(dryer.flag, /dryer/);
  assert.equal(dryer.wait.length, 1);
  assert.equal(D.posts.find(p => p.text === 'post 3').ok.length, 1);
  assert.ok(!D.posts.some(p => p.text.includes('election')));
});

test('sensitive posts: dropped, held, or shown only to people who allow them', async () => {
  for (const [rule, expect] of [['drop', 0], ['hold', 1], ['mark', 1]]) {
    const { feed, D } = setup([post(1, { nsfw: true })]);
    await feed.act('person_add', { name: 'You', preset: 'me' });
    await feed.act('person_add', { name: 'Maya', preset: 'kid' });
    await feed.act('settings', { nsfw: rule });
    if (rule === 'mark') await feed.act('person_set', { id: D.people[0].id, prefs: { adult: true } });
    await follow(feed);
    assert.equal(D.posts.length, expect, rule);
    if (rule === 'hold') assert.equal(D.posts[0].wait.length, 2);
    if (rule === 'mark') { assert.deepEqual(D.posts[0].ok, [D.people[0].id]); assert.equal(D.posts[0].wait.length, 0); }
  }
});

test('a curated feed gets one batch a day, and review can be undone', async () => {
  const { feed, D, tick } = setup([1, 2, 3, 4, 5, 6, 7].map(n => post(n)));
  await feed.act('person_add', { name: 'Maya', mode: 'curated' });
  await follow(feed);
  const maya = D.people[0];
  await feed.act('person_set', { id: maya.id, pack: 3 });
  const r = await feed.act('review_many', { ids: D.posts.map(p => p.id), ok: true, people: [maya.id] });
  assert.equal(r.count, 7);
  assert.equal(feed.feed(maya.token).items.length, 3);
  assert.equal(feed.feed(maya.token).items.length, 3, 'opening twice the same day hands out nothing more');
  tick(24);
  assert.equal(feed.feed(maya.token).items.length, 6);
  await feed.act('undo', { id: [D.posts.at(-1).id] });
  assert.equal(D.posts.at(-1).wait.length, 1);
});

test('an Everything feed can have a daily limit too', async () => {
  const { feed, D } = setup([1, 2, 3, 4, 5].map(n => post(n)));
  await feed.act('person_add', { name: 'Sam', mode: 'open' });
  await feed.act('person_set', { id: D.people[0].id, prefs: { limit: 2 } });
  await follow(feed);
  const f = feed.feed(D.people[0].token);
  assert.equal(f.items.length, 2);
  assert.equal(f.left, 0);
});

test('presets set people up for different situations', async () => {
  const { feed, D } = setup();
  await feed.act('person_add', { name: 'TV', preset: 'tv' });
  await feed.act('person_add', { name: 'Kid', preset: 'kid' });
  const [tv, kid] = D.people;
  assert.equal(tv.mode, 'open'); assert.equal(tv.prefs.autoplay, 8); assert.equal(tv.prefs.order, 'shuffle');
  assert.equal(kid.mode, 'curated'); assert.equal(kid.prefs.links, false); assert.equal(kid.prefs.quiet, '20:00-07:00');
  await feed.act('person_set', { id: kid.id, preset: 'teen' });
  assert.equal(kid.pack, 20);
  await assert.rejects(feed.act('person_set', { id: kid.id, prefs: { quiet: 'bedtime' } }));
});

test('quiet hours close the feed', () => {
  assert.equal(quietNow('21:00-07:00', Date.parse('2026-12-15T22:30:00')), '07:00');
  assert.equal(quietNow('21:00-07:00', Date.parse('2026-12-15T06:59:00')), '07:00');
  assert.equal(quietNow('21:00-07:00', Date.parse('2026-12-15T12:00:00')), null);
  assert.equal(quietNow('', Date.now()), null);
});

test('people can hide a meme or a whole source, and undo it', async () => {
  const { feed, D } = setup([post(1), post(2)]);
  await feed.act('person_add', { name: 'You', mode: 'open' });
  await follow(feed);
  const you = D.people[0];
  feed.viewer(you.token, 'hide', { id: D.posts[0].id });
  assert.equal(feed.feed(you.token).items.length, 1);
  feed.viewer(you.token, 'hide', { id: D.posts[1].id, source: true });
  assert.deepEqual(you.muted, [D.creators[0].id]);
  feed.viewer(you.token, 'hide', { id: D.posts[1].id, source: true, undo: true });
  assert.deepEqual(you.muted, []);
  await feed.act('person_set', { id: you.id, prefs: { hide: false } });
  assert.throws(() => feed.viewer(you.token, 'hide', { id: D.posts[1].id }), /turned off/);
});

test('the same picture from two places only shows once', async () => {
  const { feed, D, store } = setup([post(1), post(2)]);
  await feed.act('person_add', { name: 'You', mode: 'open' });
  const same = { buf: png, ext: 'png', kind: 'image' };
  const f2 = Feed(store, { sniff, profile: async h => ({ type: 'rss', ref: h, name: h }), posts: async () => [post(1, { key: 'a' }), post(2, { key: 'b' })], download: async () => same });
  await f2.act('creator_add', { input: 'one' });
  assert.equal(D.posts.length, 1);
});

test('old unsaved posts are cleared, saved ones stay', async () => {
  const { feed, D, tick } = setup([post(1), post(2)]);
  await feed.act('person_add', { name: 'You', mode: 'open' });
  await follow(feed);
  const you = D.people[0];
  feed.viewer(you.token, 'heart', { id: D.posts[0].id, on: true });
  tick(24 * 10);
  feed.tidy();
  assert.equal(D.posts.length, 1);
  assert.equal(D.posts[0].saved[you.id], true);
});

test('feed links are private to one person and can be replaced', async () => {
  const { feed, D } = setup();
  await feed.act('person_add', { name: 'Maya', mode: 'curated' });
  const old = D.people[0].token;
  assert.equal(feed.feed(old).name, 'Maya');
  await feed.act('person_set', { id: D.people[0].id, relink: true });
  assert.throws(() => feed.feed(old), /removed|changed/);
});

test('uploads must really be pictures or videos', async () => {
  const { feed, D } = setup();
  await feed.act('person_add', { name: 'You', mode: 'open' });
  await assert.rejects(feed.act('upload', { data: Buffer.from('<svg onload=alert(1)>').toString('base64'), people: [D.people[0].id] }));
  await feed.act('upload', { data: png.toString('base64'), people: [D.people[0].id] });
  assert.equal(D.posts.length, 1);
});

test('data from version 0.1 is brought up to date', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zf-test-'));
  fs.writeFileSync(path.join(dir, 'zoms-feed.json'), JSON.stringify({ version: 1, seq: 3, settings: { ads: true, words: '', hours: 6, cap: 2000, adsSkipped: 0 }, people: [{ id: '1', name: 'A', mode: 'open', pack: 5, keep: 5, token: 'abcdefghijkl' }], creators: [{ id: '2', did: 'did:plc:x', handle: 'x.bsky.social', name: 'X', trust: 'review', people: ['1'] }], posts: [{ id: '3', creator: '2', who: 'X', text: '', imgs: [{ file: 'a.jpg' }], ok: ['1'], wait: [], shown: {}, saved: {}, got: 1, decided: 1, flag: '', labels: [] }], asks: [], seen: [] }));
  const store = openStore(dir), feed = Feed(store, {});
  assert.equal(store.data.creators[0].type, 'bluesky');
  assert.equal(store.data.creators[0].ref, 'did:plc:x');
  assert.equal(store.data.people[0].prefs.order, 'story');
  assert.equal(store.data.posts[0].imgs[0].kind, 'image');
  assert.ok(feed.state());
});

test('the store survives a restart', async () => {
  const { feed, store, dir } = setup();
  await feed.act('person_add', { name: 'Sam', mode: 'open' });
  store.saveNow();
  assert.equal(openStore(dir).data.people[0].name, 'Sam');
  assert.equal(dayOf(Date.parse('2026-01-02T03:00:00')), '2026-01-02');
});

test('a post whose picture failed to download is tried again next time', async () => {
  const { store, D } = setup();
  let fail = true;
  const feed = Feed(store, { sniff, profile: async h => ({ type: 'rss', ref: h, name: h }), posts: async (src, since) => [post(1), post(2)].filter(p => p.at > since), download: async u => (fail && u.endsWith('x1')) ? null : { buf: Buffer.concat([png, Buffer.from(u)]), ext: 'png', kind: 'image' } }, { now: () => Date.parse('2026-12-15T12:00:00') }); // a fixed day, so the post-age limit doesn't change the result
  await feed.act('person_add', { name: 'You', mode: 'open' });
  await feed.act('creator_add', { input: 'one' });
  assert.deepEqual(D.posts.map(p => p.text), ['post 2']);
  fail = false;
  await feed.pull();
  assert.deepEqual(D.posts.map(p => p.text).sort(), ['post 1', 'post 2']);
});

test('a backup restores people, links, sources and rules', async () => {
  const a = setup();
  await a.feed.act('person_add', { name: 'Maya', preset: 'kid' });
  await a.feed.act('settings', { block: 'politics' });
  await follow(a.feed);
  const file = JSON.stringify(a.feed.backup());
  const b = setup();
  const r = await b.feed.act('restore', { backup: file });
  assert.deepEqual(r, { people: 1, sources: 1 });
  assert.equal(b.D.people[0].token, a.D.people[0].token, 'feed links keep working');
  assert.equal(b.D.settings.block, 'politics');
  await assert.rejects(b.feed.act('restore', { backup: '{"nope":1}' }), /isn’t a Zom’s Feed backup/);
  await b.feed.act('person_add', { name: 'New' });
  assert.notEqual(b.D.people[1].id, b.D.people[0].id, 'new ids don’t clash with restored ones');
});

test('an OPML file adds each website feed once', async () => {
  const a = setup();
  const text = `<opml><body><outline text="Comics"><outline type="rss" xmlUrl="https://xkcd.com/atom.xml"/><outline xmlUrl='https://example.com/feed?a=1&amp;b=2'/><outline xmlUrl="https://xkcd.com/atom.xml"/></outline></body></opml>`;
  const r = await a.feed.act('opml', { text });
  assert.equal(r.added.length + r.skipped.length, 2, 'the repeat is dropped');
  await assert.rejects(a.feed.act('opml', { text: '<opml/>' }), /No website feeds/);
});

test('sources report how their posts are landing', async () => {
  const a = setup([post(1), post(2)]);
  await a.feed.act('person_add', { name: 'A', mode: 'open' });
  await follow(a.feed);
  const token = a.D.people[0].token;
  await a.feed.viewer(token, 'heart', { id: a.D.posts[0].id, on: true });
  await a.feed.viewer(token, 'hide', { id: a.D.posts[1].id });
  const c = a.feed.state().creators[0];
  assert.deepEqual([c.shared, c.hearts, c.hides], [2, 1, 1]);
});
