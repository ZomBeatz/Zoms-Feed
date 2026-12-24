import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../server/store.mjs';
import { Feed, dayOf, quietNow, takeTurns, tidyText } from '../server/feed.mjs';
import { sniff } from '../server/net.mjs';

const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
function setup(posts = [], more = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zf-test-'));
  const store = openStore(dir);
  let clock = Date.parse('2026-12-15T12:00:00');
  let n = 0;
  const source = {
    sniff,
    async profile(h) { return { type: 'bluesky', ref: 'did:plc:' + h.split('.')[0], handle: h, name: h.split('.')[0], url: '' }; },
    async posts() { return posts; },
    async download() { return { buf: Buffer.concat([png, Buffer.from([n++])]), ext: 'png', kind: 'image' }; },
    ...more,
  };
  const feed = Feed(store, source, { now: () => clock });
  return { store, feed, D: store.data, tick: h => { clock += h * 36e5; }, now: () => clock, dir };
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
  const c = D.creators[0]; c.trust = 'auto'; c.pulled = 0; D.posts = []; D.seenKeys = []; D.seenFiles = [];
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
  assert.equal(quietNow('99:99-07:00', Date.now()), null, 'times that don’t exist are ignored');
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
  assert.ok(D.posts[0].saved[you.id]);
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
  assert.equal(store.data.people[0].prefs.order, 'mix');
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
  const feed = Feed(store, { sniff, profile: async h => ({ type: 'rss', ref: h, name: h }), posts: async () => [post(1), post(2)], download: async u => (fail && u.endsWith('x1')) ? null : { buf: Buffer.concat([png, Buffer.from(u)]), ext: 'png', kind: 'image' } }, { now: () => Date.parse('2026-12-15T12:00:00') }); // a fixed day, so the post-age limit doesn't change the result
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

test('one site being down doesn’t stop the others, and it’s left alone for longer each time', async () => {
  const down = Object.assign(new Error('Couldn’t reach that site. It may be down.'), { user: true, net: true });
  const calls = []; let offline = false;
  const { feed, D, tick } = setup([], { posts: async c => { calls.push(c.name); if (c.name === 'bad' || offline) throw down; return [post(calls.length, { key: 'n' + calls.length })]; } });
  await feed.act('person_add', { name: 'You', mode: 'open' });
  await feed.act('creator_add', { input: 'bad.example' }); await feed.act('creator_add', { input: 'good.example' });
  const r = await feed.pull();
  assert.equal(r.added, 1); assert.equal(r.problems, 1); assert.equal(r.error, undefined);
  const bad = D.creators.find(c => c.name === 'bad');
  assert.ok(bad.next > bad.pulled); calls.length = 0;
  await feed.pull(undefined, { auto: true }); assert.deepEqual(calls, ['good'], 'the timer gives it a rest');
  tick(24); calls.length = 0; await feed.pull(undefined, { auto: true }); assert.equal(calls.length, 2);
  offline = true; assert.match((await feed.pull()).error, /Couldn’t reach any site/, 'only when every one of them fails');
});

test('undated posts come in, and one with a wrong date doesn’t block the rest', async () => {
  const list = [post(1, { at: 0 }), post(2)], { feed, D } = setup(list);
  await feed.act('person_add', { name: 'You', mode: 'open' }); await follow(feed);
  assert.equal(D.posts.length, 2);
  list.push(post(3, { at: 0 }), post(4)); await feed.pull();
  assert.equal(D.posts.length, 4);
});

test('a ranked list keeps its best posts, not its newest', async () => {
  const { feed, D } = setup([5, 4, 3, 2, 1].map(n => post(n, { key: 'r' + n, at: post(9).at - n })), { traits: () => ({ ranked: true }) });
  await feed.act('person_add', { name: 'You', mode: 'open' }); await feed.act('settings', { perCheck: 2 }); await follow(feed);
  assert.deepEqual(D.posts.map(p => p.text).sort(), ['post 4', 'post 5']);
});

test('files that will never work are given up on, flaky ones get three tries', async () => {
  let tries = 0;
  const { feed, D } = setup([post(1), post(2)], { download: async u => { if (u.endsWith('x1')) return { skip: true }; tries++; return null; } });
  await feed.act('person_add', { name: 'You', mode: 'open' }); await follow(feed);
  for (let i = 0; i < 5; i++) await feed.pull();
  assert.equal(tries, 3); assert.equal(D.posts.length, 0); assert.ok(D.seenKeys.includes('k1') && D.seenKeys.includes('k2'));
});

test('one person’s mute or a busy check never makes a post come in twice', async () => {
  let calls = 0; const { feed, D } = setup([post(1)], { posts: async () => { calls++; await new Promise(r => setTimeout(r, 20)); return [post(1)]; } });
  await feed.act('person_add', { name: 'You', mode: 'open' });
  await Promise.all([follow(feed), new Promise(r => setTimeout(r, 5)).then(() => feed.pull())]);
  assert.equal(calls, 1); assert.equal(D.posts.length, 1);
});

test('someone added later gets what’s already here, under their own rules', async () => {
  const { feed, D } = setup([post(1), post(2)]);
  await feed.act('person_add', { name: 'You', mode: 'open' }); await follow(feed);
  await feed.act('person_add', { name: 'Sam', mode: 'open' }); await feed.act('person_add', { name: 'Maya', mode: 'curated' });
  const [, sam, maya] = D.people;
  assert.equal(feed.feed(sam.token).items.length, 2); assert.equal(feed.feed(maya.token).items.length, 0);
  assert.equal(D.posts.filter(x => x.wait.includes(maya.id)).length, 2);
});

test('a source added before any person waits for one', async () => {
  const { feed, D } = setup([post(1)]);
  assert.equal((await follow(feed)).nobody, true); assert.equal(D.posts.length, 0);
  await feed.act('person_add', { name: 'You', mode: 'open' }); await new Promise(r => setTimeout(r, 30));
  assert.equal(D.posts.length, 1);
});

test('posts nobody reviews are forgotten in time, approved ones wait their turn', async () => {
  const { feed, D, tick } = setup([1, 2, 3, 4].map(n => post(n)));
  await feed.act('person_add', { name: 'Maya', mode: 'curated' }); const maya = D.people[0];
  await feed.act('person_set', { id: maya.id, pack: 1, keep: 1 }); await follow(feed);
  await feed.act('review_many', { ids: D.posts.slice(0, 3).map(p => p.id), ok: true, people: [maya.id] });
  tick(24 * 15); feed.tidy();
  assert.equal(D.posts.length, 3, 'the unreviewed one is gone, the approved ones are still coming');
});

test('switching to curated keeps what was seen and holds the rest for review', async () => {
  const { feed, D } = setup([post(1), post(2)]);
  await feed.act('person_add', { name: 'Sam', mode: 'open' }); await follow(feed);
  const sam = D.people[0]; feed.viewer(sam.token, 'seen', { ids: [D.posts[0].id] });
  await feed.act('person_set', { id: sam.id, mode: 'curated' });
  assert.deepEqual(D.posts.map(x => x.wait.length), [0, 1]);
  const items = feed.feed(sam.token).items; assert.equal(items.length, 1); assert.equal(items[0].seen, true);
});

test('memes can be sent to someone else, and curated feeds still need an OK', async () => {
  const { feed, D } = setup([post(1)]);
  for (const [name, mode] of [['Ann', 'open'], ['Ben', 'open'], ['Kid', 'curated']]) await feed.act('person_add', { name, mode });
  const [ann, ben, kid] = D.people; D.creators.length = 0;
  await feed.act('creator_add', { input: 'pals.bsky.social', people: [ann.id] }); const id = D.posts[0].id;
  assert.deepEqual(feed.viewer(ann.token, 'send', { id, to: ben.id }), { name: 'Ben', waiting: false });
  assert.equal(feed.feed(ben.token).items[0].from, 'Ann');
  assert.equal(feed.viewer(ann.token, 'send', { id, to: kid.id }).waiting, true);
  assert.equal(feed.feed(kid.token).items.length, 0); assert.equal(feed.state().waiting, 1);
  await feed.act('review', { id, ok: true, people: [kid.id] });
  assert.equal(feed.feed(kid.token).items[0].from, 'Ann');
  assert.throws(() => feed.viewer(ben.token, 'send', { id: 'nope', to: ann.id }));
});

test('review can be filtered on the server and decided all at once', async () => {
  const { feed, D } = setup([...Array(70).keys()].map(n => post(n, { text: n % 2 ? 'odd one' : 'even one' })));
  await feed.act('person_add', { name: 'Maya', mode: 'curated' }); await feed.act('settings', { perCheck: 50 }); await follow(feed); await feed.pull();
  assert.equal(D.posts.length, 70);
  const s = feed.state('', { q: 'ODD' }); assert.equal(s.waiting, 70); assert.equal(s.matching, 35);
  const r = await feed.act('review_many', { all: { q: 'odd' }, ok: true }); assert.equal(r.count, 35);
  assert.equal(feed.state().waiting, 35);
  await feed.act('undo', { id: r.ids }); assert.equal(feed.state().waiting, 70);
});

test('previews never save anything, and leave adult posts out', async () => {
  const { feed, D, store } = setup([post(1), post(2, { nsfw: true })]);
  const r = await feed.act('preview', { input: 'pals.bsky.social' });
  assert.equal(r.items.length, 1); assert.equal(r.hidden, 1); assert.equal(D.creators.length, 0);
  assert.ok(feed.peek(r.items[0].src.split('/').pop())); assert.equal(fs.readdirSync(store.images).length, 0);
});

test('the first visit sets up a person and follows a few things', async () => {
  const { feed, D } = setup([post(1)]);
  const r = await feed.act('start', { name: 'Zed', preset: 'me', inputs: ['a.example', 'b.example'] });
  assert.equal(r.added.length, 2); assert.equal(D.people[0].name, 'Zed'); assert.equal(D.creators.length, 2);
  await assert.rejects(feed.act('start', { name: 'Again' }), /already set up/);
});

test('sources take turns, and hashtag walls are trimmed', () => {
  assert.deepEqual(takeTurns(['a1', 'a2', 'a3', 'b1', 'c1'], x => x[0]), ['a1', 'b1', 'c1', 'a2', 'a3']);
  assert.equal(tidyText('Look at him #cat #cats #catsofmastodon'), 'Look at him');
  assert.equal(tidyText('My #cat is great'), 'My #cat is great');
  assert.equal(tidyText('One #tag'), 'One #tag');
  assert.equal(tidyText('Funny\ncross-posted from: https://a.b/post/1\nhttps://a.b/x\nsee https://a.b'), 'Funny\n\nsee https://a.b');
});

test('odd action names can’t reach built-in functions', async () => {
  const { feed } = setup();
  for (const name of ['constructor', 'toString', '__proto__', 'nope']) await assert.rejects(feed.act(name, {}), /Unknown action/);
});

test('only you can read what it saves, also in folders from older versions', { skip: process.platform === 'win32' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zf-mode-')); fs.mkdirSync(path.join(dir, 'images'), { mode: 0o755 });
  openStore(dir);
  assert.equal(fs.statSync(path.join(dir, 'images')).mode & 0o777, 0o700);
});

const three = async (preset = 'me') => {
  const s = setup([]), { feed, D } = s;
  await feed.act('person_add', { name: 'You', preset });
  for (const n of ['cats', 'comics', 'frogs']) await feed.act('creator_add', { input: n + '.bsky.social' });
  const [cats, comics, frogs] = D.creators.map(c => c.id), token = D.people[0].token;
  return { ...s, cats, comics, frogs, token, you: D.people[0], make: b => feed.viewer(token, 'profile', b), list: () => feed.feed(token).profiles };
};

test('profiles: someone makes, changes, orders and removes their own', async () => {
  const { feed, D, cats, comics, frogs, token, make, list } = await three();
  assert.deepEqual(list(), []);
  assert.deepEqual(feed.feed(token).follows.map(c => c.name), ['cats', 'comics', 'frogs']);
  const a = make({ name: '  Cat   break ', src: [cats, 'nope', cats] }), b = make({ name: 'Comics', src: [comics], sent: true });
  assert.deepEqual(list(), [{ id: a.id, name: 'Cat break', src: [cats], sent: false, order: '' }, { id: b.id, name: 'Comics', src: [comics], sent: true, order: '' }]);
  make({ id: a.id, src: [cats, frogs] });
  assert.deepEqual(list()[0], { id: a.id, name: 'Cat break', src: [cats, frogs], sent: false, order: '' }, 'the name stays when only the sources change');
  make({ id: b.id, to: 0 });
  assert.deepEqual(list().map(q => q.name), ['Comics', 'Cat break']);
  for (const [bad, why] of [[{ name: ' ', src: [cats] }, /name/], [{ name: 'comics', src: [cats] }, /already a profile/], [{ name: 'Empty', src: [] }, /at least one/], [{ id: '999', name: 'x', src: [cats] }, /removed/], [{ name: 'x', src: ['nope'] }, /at least one/]]) assert.throws(() => make(bad), why);
  for (let i = list().length; i < 20; i++) make({ name: 'p' + i, src: [cats] });
  assert.throws(() => make({ name: 'one more', src: [cats] }), /20 profiles/);
  // Everything can be put away once there's a profile, and comes back when the last one goes.
  make({ all: false }); assert.equal(feed.feed(token).prefs.all, false);
  for (const q of list()) make({ id: q.id, del: true });
  assert.equal(feed.feed(token).prefs.all, true);
  assert.throws(() => make({ all: false }), /Make a profile first/);
  assert.equal(D.people[0].profiles.length, 0);
});

test('profiles only ever hold sources that person gets, and follow what happens to them', async () => {
  const { feed, D, cats, comics, frogs, token, you, make, list } = await three();
  await feed.act('creator_set', { id: frogs, people: [] });
  assert.throws(() => make({ name: 'Frogs', src: [frogs] }), /at least one/, 'a feed link can’t add sources');
  const { id } = make({ name: 'Mix', src: [cats, comics] });
  // A source they hid drops out, survives a change, and is back when it's shown again.
  you.muted.push(comics);
  assert.deepEqual(list()[0].src, [cats]);
  make({ id, src: [cats], name: 'Mixed' });
  await feed.act('person_set', { id: you.id, unmute: comics });
  assert.deepEqual(list()[0].src, [cats, comics]);
  // From the manager, picking a source they don't get yet gives it to them.
  await feed.act('profile', { person: you.id, id, src: [cats, frogs] });
  assert.deepEqual(D.creators.find(c => c.id === frogs).people, [you.id]);
  assert.deepEqual(list()[0].src, [cats, frogs]);
  assert.equal(feed.state().people[0].profiles[0].name, 'Mixed');
  // A source can be put in profiles from its own settings, or as it's added.
  await feed.act('creator_set', { id: comics, profiles: [id] });
  await feed.act('creator_set', { id: cats, profiles: [] });
  assert.deepEqual(list()[0].src, [frogs, comics]);
  const c = await feed.act('creator_add', { input: 'dogs.bsky.social', people: [], profiles: [id] });
  assert.ok(D.creators.find(x => x.id === c.id).people.includes(you.id));
  await feed.act('creator_del', { id: frogs });
  assert.deepEqual(list()[0].src, [comics, c.id]);
  assert.equal(feed.feed(token).profiles.length, 1);
});

test('profiles can’t be used to get around review, and can be left to the manager', async () => {
  const { feed, D, cats, token, make, list, you } = await three('kid');
  you.prefs.quiet = '';
  assert.throws(() => make({ name: 'Cats', src: [cats] }), /turned off/);
  assert.deepEqual(feed.feed(token).follows, []);
  await feed.act('profile', { person: you.id, name: 'Cats', src: [cats] });
  assert.equal(list().length, 1, 'they can still swap to the ones you made');
  D.posts.push({ ...structuredClone({ id: 'w1', key: 'w', creator: cats, who: 'cats', text: 'waiting', imgs: [{ file: 'a.png', kind: 'image' }], at: 1, got: Date.now(), labels: [], flag: '' }), ok: [], okAt: {}, wait: [you.id], shown: {}, saved: {}, hidden: {}, seen: {}, from: {} });
  assert.equal(feed.feed(token).items.length, 0);
});

test('profiles come along in a backup, and setups from before profiles still open', async () => {
  const { feed, D, cats, comics, make, you } = await three();
  make({ name: 'Cats', src: [cats], sent: true }); make({ name: 'Comics', src: [comics] }); make({ all: false });
  const saved = JSON.parse(JSON.stringify(feed.backup())), other = setup([]);
  await other.feed.act('restore', { backup: saved });
  assert.deepEqual(other.D.people[0].profiles, you.profiles);
  assert.equal(other.D.people[0].prefs.all, false);
  const next = await other.feed.act('person_add', { name: 'New' });
  assert.ok(![...you.profiles.map(q => q.id), you.id, ...D.creators.map(c => c.id)].includes(next.id), 'new ids don’t clash with restored ones');
  // An older backup has none of this, and a broken one can't bring in nonsense.
  for (const p of saved.people) { delete p.profiles; delete p.prefs.all; delete p.prefs.profiles; p.prefs.filters = false; }
  await other.feed.act('restore', { backup: saved });
  assert.deepEqual([other.D.people[0].profiles, other.D.people[0].prefs.all, other.D.people[0].prefs.profiles], [[], true, false]);
  saved.people[0].profiles = [{ id: 5, name: 'x'.repeat(99), src: ['nope', cats, 7] }, null, 'hi', { name: 'no id' }];
  await other.feed.act('restore', { backup: saved });
  assert.deepEqual(other.D.people[0].profiles, [{ id: '5', name: 'x'.repeat(24), src: [cats], sent: false, order: '' }]);
});

test('the first visit can make a profile for each thing you like', async () => {
  const { feed, D } = setup([]);
  const r = await feed.act('start', { name: 'You', preset: 'me', inputs: ['cats.a.com', 'kittens.a.com', 'comics.a.com'], profiles: [{ name: 'Cats', inputs: ['cats.a.com', 'kittens.a.com'] }, { name: 'Comics', inputs: ['comics.a.com'] }, { name: 'Dogs', inputs: ['gone.a.com'] }] });
  assert.equal(r.added.length, 3);
  assert.deepEqual(D.people[0].profiles.map(q => [q.name, q.src.length]), [['Cats', 2], ['Comics', 1]]);
});

test('a note goes along with a meme, tidied up, and only to who it was for', async () => {
  const { feed, D } = setup([post(1), post(2)]);
  for (const [name, preset] of [['Ann', 'me'], ['Ben', 'me'], ['Kid', 'kid']]) await feed.act('person_add', { name, preset });
  const [ann, ben, kid] = D.people;
  await follow(feed); for (const x of D.posts) { x.ok = [ann.id]; x.wait = []; }
  const [a, b] = D.posts;
  feed.viewer(ann.token, 'send', { id: a.id, to: ben.id, note: '  this   is\n you ' + 'x'.repeat(200) });
  const got = feed.feed(ben.token).items.find(x => x.id === a.id);
  assert.equal(got.from, 'Ann'); assert.equal(got.note, ('this is you ' + 'x'.repeat(200)).slice(0, 100));
  assert.equal(feed.feed(ann.token).items.find(x => x.id === a.id).note, '', 'the note isn’t on everyone’s copy');
  feed.viewer(ann.token, 'send', { id: b.id, to: kid.id, note: 'look' });
  assert.deepEqual(feed.state().pending.find(x => x.id === b.id).notes, { [kid.id]: 'look' }, 'you read it before a curated feed does');
  await feed.act('person_del', { id: ben.id }); assert.equal(a.notes[ben.id], undefined);
});

test('a profile can have its own order, and a made-up one is ignored', async () => {
  const { feed, D } = setup([post(1)]);
  await feed.act('person_add', { name: 'You', preset: 'me' }); await follow(feed);
  const you = D.people[0], src = [D.creators[0].id], order = () => feed.feed(you.token).profiles[0].order;
  const { id } = await feed.act('profile', { person: you.id, name: 'Top', src, order: 'top' }); assert.equal(order(), 'top');
  await feed.act('profile', { person: you.id, id, name: 'Best' }); assert.equal(order(), 'top', 'kept when something else changes');
  await feed.act('profile', { person: you.id, id, order: 'sideways' }); assert.equal(order(), '');
});

test('what you change while pictures are still downloading counts', async () => {
  let during = async () => {}, n = 0;
  const { feed, D } = setup([post(1)], { async download() { await during(); return { buf: Buffer.concat([png, Buffer.from([99, n++])]), ext: 'png', kind: 'image' }; } });
  await feed.act('person_add', { name: 'You', preset: 'me' }); await feed.act('person_add', { name: 'Sam', preset: 'me' });
  const [you, sam] = D.people;
  during = () => feed.act('person_set', { id: sam.id, mode: 'curated' });
  await follow(feed);
  assert.deepEqual(D.posts[0].ok, [you.id]); assert.deepEqual(D.posts[0].wait, [sam.id], 'a feed that became curated waits for your OK');
  assert.ok(D.creators[0].last > 0, 'remembers when the source last had something new');
});

test('a source removed while it’s being read leaves nothing behind', async () => {
  let during = async () => {};
  let n = 0;
  const { feed, D, dir } = setup([post(1), post(2), post(3)], { async download() { await during(); return { buf: Buffer.concat([png, Buffer.from([77, n++])]), ext: 'png', kind: 'image' }; } });
  await feed.act('person_add', { name: 'You', preset: 'me' });
  during = async () => { if (D.creators.length) await feed.act('creator_del', { id: D.creators[0].id }); };
  await follow(feed).catch(() => {});
  assert.equal(D.creators.length, 0); assert.equal(D.posts.length, 0); assert.deepEqual(fs.readdirSync(path.join(dir, 'images')), []);
});
