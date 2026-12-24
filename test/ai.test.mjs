// The optional AI check, against a pretend Ollama server on this computer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { openStore } from '../server/store.mjs';
import { Feed } from '../server/feed.mjs';
import * as net from '../server/net.mjs';
import { pick, verdict } from '../server/ai.mjs';

const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
const gif = Buffer.from('GIF89a0000000000');

// Answers "unsafe" for pictures whose last byte is odd.
async function fakeOllama({ broken = false, models = [{ name: 'llava:latest' }] } = {}) {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    if (req.url === '/api/tags') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ models })); }
    if (req.url === '/api/generate') {
      if (broken) { res.writeHead(500); return res.end('model not loaded'); }
      const j = JSON.parse(body); seen.push(j);
      const last = Buffer.from(j.images[0], 'base64').at(-1);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ response: JSON.stringify(last % 2 ? { safe: false, reason: 'shows a weapon' } : { safe: true, reason: 'a cat' }) }));
    }
    res.writeHead(404); res.end();
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, seen, close: () => server.close() };
}

function setup(posts) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zf-ai-'));
  const store = openStore(dir);
  const source = {
    sniff: net.sniff, trust: net.trust,
    async profile(h) { return { type: 'bluesky', ref: 'did:plc:' + h, handle: h, name: h, url: '' }; },
    async posts() { return [...posts]; },
    async download(url) { const n = +url.split('/').pop(); return url.includes('gif') ? { buf: Buffer.concat([gif, Buffer.from([n])]), ext: 'gif', kind: 'image' } : { buf: Buffer.concat([png, Buffer.from([n])]), ext: 'png', kind: 'image' }; },
  };
  return { feed: Feed(store, source), D: store.data };
}
const post = (n, url = `https://cdn.example/${n}`) => ({ key: 'k' + n, at: Date.now() - 6e4 + n, text: 'post ' + n, media: [{ url, kind: 'image', w: 1, h: 1, alt: '' }], ad: false, nsfw: false, labels: [], link: '', score: 0, author: '' });

test('the AI holds what it isn’t sure about for curated feeds, auto-approve or not', async () => {
  const ai = await fakeOllama();
  try {
    const list = [];
    const { feed, D } = setup(list);
    await feed.act('person_add', { name: 'Me', preset: 'me' });
    await feed.act('person_add', { name: 'Kid', preset: 'kid' });
    await feed.act('settings', { ai: { on: true, url: ai.url + '/', model: 'llava' } });
    assert.equal(D.settings.ai.url, ai.url, 'the address is tidied up');
    const test = await feed.act('ai_test', {});
    assert.equal(test.found, true);
    await feed.act('creator_add', { input: 'pals' });
    await feed.act('creator_set', { id: D.creators[0].id, trust: 'auto' });
    list.push(post(2), post(3), post(4, 'https://cdn.example/gif/4'));
    await feed.act('pull', {});
    const [me, kid] = D.people;
    const by = n => D.posts.find(x => x.text === 'post ' + n);
    assert.deepEqual(by(2).ok.sort(), [me.id, kid.id].sort(), 'safe picture goes straight through');
    assert.equal(by(2).ai, 'safe');
    assert.deepEqual(by(3).ok, [me.id], 'Everything feeds still get it');
    assert.deepEqual(by(3).wait, [kid.id], 'the kid’s copy waits for you');
    assert.equal(by(3).flag, 'AI check: shows a weapon');
    assert.deepEqual(by(4).wait, [kid.id], 'a GIF the AI can’t look at waits too');
    assert.equal(by(4).ai, 'unchecked');
    assert.equal(ai.seen.length, 2, 'only still pictures are sent to the AI');
    assert.equal(ai.seen[0].model, 'llava');
    assert.equal(D.settings.aiHeld, 1);
    assert.equal(feed.state().pending.find(x => x.text === 'post 3').ai, 'unsafe');
  } finally { ai.close(); net.trust([]); }
});

test('with the AI watching everyone, Everything feeds wait too; a broken AI server holds, never lets in', async () => {
  const ai = await fakeOllama({ broken: true });
  try {
    const { feed, D } = setup([post(2)]);
    await feed.act('person_add', { name: 'Me', preset: 'me' });
    await feed.act('settings', { ai: { on: true, url: ai.url, model: 'llava', who: 'all' } });
    await feed.act('creator_add', { input: 'pals' });
    const x = D.posts[0];
    assert.deepEqual(x.ok, []);
    assert.deepEqual(x.wait, [D.people[0].id]);
    assert.equal(x.flag, 'The AI check didn’t answer');
    assert.match(D.creators[0].aiError, /error 500/);
  } finally { ai.close(); net.trust([]); }
});

test('bad bridge and AI addresses are refused, and a backup keeps them tidy', async () => {
  const { feed, D } = setup([]);
  await assert.rejects(feed.act('settings', { bridges: 'not a url' }), /isn’t a web address/);
  await assert.rejects(feed.act('settings', { bridges: 'ftp://x.example' }), /http or https/);
  await assert.rejects(feed.act('settings', { ai: { url: 'http://user:pw@x.example' } }), /plain http/);
  await feed.act('settings', { bridges: 'http://192.168.1.20:1200/\nhttp://192.168.1.20:1200 https://rsshub.example' });
  assert.deepEqual(D.settings.bridges, ['http://192.168.1.20:1200', 'https://rsshub.example']);
  assert.equal(net.isTrusted('http://192.168.1.20:1200/twitter/user/x'), true);
  const b = feed.backup();
  b.settings.bridges = ['javascript:alert(1)'];
  await feed.act('restore', { backup: b });
  assert.deepEqual(D.settings.bridges, []);
  assert.equal(net.isTrusted('http://192.168.1.20:1200/twitter/user/x'), false);
});

test('a model that can’t see pictures is never asked about one', async () => {
  const ai = await fakeOllama({ models: [{ name: 'coder:30b', capabilities: ['completion', 'tools'] }, { name: 'gemma3:4b', capabilities: ['completion', 'vision'] }] });
  try {
    const { feed, D } = setup([post(2)]);
    await feed.act('person_add', { name: 'Me', preset: 'me' });
    await feed.act('settings', { ai: { on: true, url: ai.url, model: 'coder:30b', who: 'all' } });
    const r = await feed.act('ai_test', {}); assert.equal(r.found, false); assert.match(r.message, /can only read text.*gemma3:4b/); assert.deepEqual(r.models, ['gemma3:4b']);
    await feed.act('creator_add', { input: 'pals' });
    assert.equal(ai.seen.length, 0); assert.deepEqual(D.posts[0].ok, []); assert.match(D.creators[0].aiError, /can’t see pictures/);
    assert.equal((await feed.act('ai_test', { url: ai.url, model: 'gemma3' })).found, true, 'the short name is enough');
  } finally { ai.close(); net.trust([]); }
});

test('reads the AI’s answer carefully', () => {
  assert.equal(verdict('{"safe": true, "reason": "a cat"}').safe, true);
  for (const s of ['This is not safe for children.', 'It isn’t safe.', "It isn't really safe", 'unsafe', '{"safe": false}']) assert.equal(verdict(s)?.safe, false, s);
  assert.equal(verdict('This looks safe.').safe, true); assert.equal(verdict('a cat in a box'), null);
  const list = [{ name: 'qwen:7b' }, { name: 'llava:latest' }]; assert.equal(pick(list, 'llava').name, 'llava:latest'); assert.equal(pick(list, 'qwen').name, 'qwen:7b'); assert.equal(pick(list, 'qwen:30b'), undefined, 'a different size is a different model');
});
