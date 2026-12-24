import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../server/store.mjs';
import { Feed } from '../server/feed.mjs';
import { coded, never, racy, tooYoung } from '../server/grown.mjs';
import * as sources from '../server/sources.mjs';
import * as net from '../server/net.mjs';

const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
const post = (n, extra = {}) => ({ key: 'k' + n, at: Date.now() - 6e4 + n, text: 'post ' + n, media: [{ url: 'https://cdn.example/x' + n, kind: 'image', w: 1, h: 1, alt: '' }], ad: false, nsfw: false, labels: [], link: '', score: 1, author: '', ...extra });
async function setup(posts, found = []) {
  const store = openStore(fs.mkdtempSync(path.join(os.tmpdir(), 'zf-grown-'))); let n = 0; const asked = [];
  const feed = Feed(store, {
    SUGGESTED: sources.SUGGESTED, TOPICS: sources.TOPICS, sniff: net.sniff,
    async profile(h) { return { type: 'bluesky', ref: h, handle: h, name: h, url: '', adult: h.startsWith('spicy') }; }, async posts() { return structuredClone(posts); },
    async download() { return { buf: Buffer.concat([png, Buffer.from([n++])]), ext: 'png', kind: 'image' }; }, async find(q, o) { asked.push(o); return { found, more: [] }; },
  });
  await feed.act('person_add', { name: 'You', mode: 'open' });
  return { feed, D: store.data, asked, me: () => store.data.people[0], on: async () => { await feed.act('settings', { nsfw: 'mark' }); await feed.act('person_set', { id: store.data.people[0].id, prefs: { adult: true } }); } };
}

test('18+: off to begin with, and nothing adult is offered, found or followed', async () => {
  const { feed, D, me, asked } = await setup([post(1)], [{ input: 'a', name: 'Plain', adult: false }, { input: 'b', name: 'Spicy', adult: true }]);
  assert.equal(D.settings.nsfw, 'drop'); assert.equal(me().prefs.adult, false); assert.equal(me().prefs.blur, true);
  const s = feed.state(); assert.ok(!('adult' in s.topics)); assert.ok(!s.suggested.some(x => x.adult)); assert.ok(s.suggested.length > 20);
  const r = await feed.act('find', { q: 'things' }); assert.deepEqual([r.found.map(f => f.name), r.hidden, asked[0].adult], [['Plain'], 1, false]);
  assert.deepEqual(await feed.act('preview', { input: 'spicy.example' }), { off: true, name: 'spicy.example', handle: 'spicy.example' });
  await assert.rejects(feed.act('creator_add', { input: 'spicy.example' }), /18\+.*Settings/);
  assert.equal(D.creators.length, 0);
});

test('18+: once it’s on, adult places are found and followed, and all their posts count as adult', async () => {
  const { feed, D, me, on, asked } = await setup([post(1), post(2, { nsfw: true })], [{ input: 'b', name: 'Spicy', adult: true }]);
  await on();
  const s = feed.state(); assert.equal(s.topics.adult, '18+'); assert.ok(s.suggested.filter(x => x.topic === 'adult').length > 5);
  assert.deepEqual([(await feed.act('find', { q: 'things' })).found.length, asked[0].adult], [1, true]);
  await feed.act('creator_add', { input: 'spicy.example' });
  assert.deepEqual(D.posts.map(p => p.nsfw), [true, true]);                              // the unmarked one too
  assert.equal(feed.feed(me().token).items.length, 2);
  // Someone else in the house who didn't turn it on gets none of it.
  await feed.act('person_add', { name: 'Sam', mode: 'open' }); D.creators[0].people.push(D.people[1].id); D.creators[0].pulled = 0; D.seenKeys = []; D.seenFiles = []; D.prints = []; await feed.pull();
  assert.equal(feed.feed(D.people[1].token).items.length, 0);
});

test('18+: turning it off hides what’s already here and stops reading adult sources', async () => {
  const { feed, D, me, on } = await setup([post(1)]);
  await on(); await feed.act('creator_add', { input: 'spicy.example' }); const n = () => feed.feed(me().token).items.length; assert.equal(n(), 1);
  feed.viewer(me().token, 'heart', { id: D.posts[0].id, on: true });
  await feed.act('settings', { nsfw: 'drop' }); assert.equal(n(), 0);
  const was = D.creators[0].pulled; await new Promise(go => setTimeout(go, 5)); await feed.pull(); assert.equal(D.creators[0].pulled, was);
  await feed.act('settings', { nsfw: 'mark' }); assert.equal(n(), 1);
});

test('18+: anything adult that hints at minors never gets in, whatever the settings', async () => {
  const { feed, D, on } = await setup([post(1, { nsfw: true, text: 'cute teen' }), post(2, { nsfw: true, labels: ['underage'] }), post(3, { text: '#loli' }), post(4, { nsfw: true, text: 'hello. Minors DNI, 18+ only' }), post(5, { text: 'my kids love this' })]);
  await on(); await feed.act('creator_add', { input: 'pals.example' });
  assert.deepEqual(D.posts.map(p => p.key), ['k4', 'k5']); assert.equal(D.settings.blockedCount, 3);
  await assert.rejects(feed.act('creator_add', { input: 'spicy.teens' }), /doesn’t follow/);
  await assert.rejects(sources.find('jailbait'), /doesn’t look for that/);
  for (const t of ['teens', '#schoolgirl', '16yo', '17 years old', 'barely legal', 'preteen']) assert.ok(tooYoung(t), t);
  for (const t of ['No minors!', 'minors do not interact', 'MINORS WILL BE BLOCKED', '18 years old', 'canteen lady', '25yo', 'thirteen cats']) assert.ok(!tooYoung(t), t);
  assert.ok(never('lolicon')); assert.ok(!coded('underage drinking')); assert.ok(!coded('ロリータ')); assert.ok(racy('NSFW art')); assert.ok(!racy('Nudibranchs of the reef'));
});

test('18+: search asks for the adult side only when it’s allowed', async () => {
  const asked = [], gens = [{ uri: 'at://did:plc:a/app.bsky.feed.generator/one', displayName: 'Tattoo NSFW', description: '', likeCount: 5, creator: { handle: 'a.example' } }, { uri: 'at://did:plc:a/app.bsky.feed.generator/two', displayName: 'NSFW teens', description: '', likeCount: 5, creator: { handle: 'a.example' } }];
  net.setTransport(async url => { asked.push(decodeURIComponent(url)); const body = /getPopularFeedGenerators/.test(url) ? { feeds: gens } : {}; return { status: 200, type: 'application/json', url, body: Buffer.from(JSON.stringify(body)) }; });
  try {
    const wants = () => asked.splice(0).filter(u => / nsfw|\+nsfw/.test(u)).length;
    await sources.find('tattoo'); assert.equal(wants(), 0);
    const r = await sources.find('tattoo', { adult: true }); assert.ok(wants() > 0); assert.deepEqual(r.found.map(f => [f.name, f.adult]), [['Tattoo NSFW', true]]);
    const y = await sources.find('teen tattoo', { adult: true }); assert.equal(wants(), 0); assert.ok(!y.found.some(f => f.adult));
  } finally { net.setTransport(null); }
});
