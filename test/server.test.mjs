// Starts the real web server with the demo and talks to it the way a browser would.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const APP = fileURLToPath(new URL('../server/index.mjs', import.meta.url));
// Makes looking up a file take 30 ms, so a test can hang up in the middle of it.
const SLOW = 'data:text/javascript,' + encodeURIComponent("import fs from 'node:fs'; const stat = fs.stat; fs.stat = (p, done) => stat(p, (...r) => setTimeout(() => done(...r), 30));");
let child, port, key, feedPath;
const ask = (method, path, { headers = {}, body, host } = {}) => new Promise((done, fail) => {
  const data = body === undefined ? undefined : JSON.stringify(body);
  const r = http.request({ host: '127.0.0.1', port, method, path, headers: { Host: host || `localhost:${port}`, ...(data && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }), ...headers } }, res => {
    const parts = []; res.on('data', c => parts.push(c)); res.on('end', () => { const buf = Buffer.concat(parts); let json; try { json = JSON.parse(buf); } catch {} done({ status: res.statusCode, headers: res.headers, buf, json, text: buf.toString() }); });
  }); r.on('error', fail); r.end(data);
});
const act = (name, body, more) => ask('POST', '/api/act/' + name, { body, ...more });
before(async () => {
  child = spawn(process.execPath, ['--import', SLOW, APP, '--demo', '--lan', '--port', '0']); let out = '';
  await new Promise((ok, no) => { child.stdout.on('data', d => { out += d; if (/Ctrl\+C/.test(out)) ok(); }); child.on('exit', () => no(new Error(out))); });
  port = +out.match(/localhost:(\d+)/)[1]; key = out.match(/key=([\w-]+)/)?.[1];
  const s = (await ask('GET', '/api/state')).json; key ||= new URL(s.managerLink).searchParams.get('key'); feedPath = new URL(s.people[0].link).pathname;
});
after(() => child.kill());

test('pages load with their safety headers, and assets are cached by their contents', async () => {
  for (const p of ['/', feedPath, '/assets/feed.js', '/assets/manager.js', '/assets/zb.css', '/icon.svg', '/icon-192.png', '/manifest.webmanifest', feedPath + '/manifest.webmanifest', '/robots.txt', '/healthz']) {
    const r = await ask('GET', p); assert.equal(r.status, 200, p); assert.match(r.headers['content-security-policy'], /default-src 'self'/); assert.equal(r.headers['x-content-type-options'], 'nosniff');
  }
  const a = await ask('GET', '/assets/feed.js'); assert.equal((await ask('GET', '/assets/feed.js', { headers: { 'If-None-Match': a.headers.etag } })).status, 304);
  for (const p of ['/assets/../server/index.mjs', '/assets/%2e%2e%2fserver%2findex.mjs', '/img/..%2fzoms-feed.json', '/img/../zoms-feed.json', '/nope']) assert.equal((await ask('GET', p)).status, 404, p);
});

test('managing needs this computer or the manager link', async () => {
  const far = { host: `192.168.1.20:${port}` };
  assert.match((await ask('GET', '/', far)).text, /manager link/); assert.equal((await ask('GET', '/api/state', far)).status, 403);
  assert.equal((await ask('GET', '/api/state', { headers: { 'X-Forwarded-For': '1.2.3.4' } })).status, 403, 'a proxy on this computer isn’t you');
  assert.equal((await ask('GET', '/?key=wrong', far)).headers['set-cookie'], undefined);
  const ok = await ask('GET', '/?key=' + key, far); assert.equal(ok.status, 302); assert.match(ok.headers['set-cookie'][0], /HttpOnly; SameSite=Strict/);
  assert.equal((await ask('GET', '/api/state', { ...far, headers: { Cookie: 'zf_key=' + key } })).status, 200);
  assert.equal((await ask('GET', '/', { host: 'evil.example' })).status, 421, 'other names are refused');
});

test('other websites can’t press buttons here', async () => {
  assert.equal((await act('pull', {}, { headers: { Origin: 'https://evil.example' } })).status, 403);
  assert.equal((await ask('POST', '/api/act/pull', { headers: { 'Content-Type': 'text/plain' } })).status, 403);
  assert.equal((await ask('PUT', '/api/state')).status, 405);
  assert.equal((await ask('POST', '/api/act/settings', { body: [1] })).status, 400);
  assert.equal((await act('nope', {})).status, 404);
  assert.equal((await ask('POST', '/api' + feedPath.replace('/f/', '/feed/') + '/seen', { body: { ids: ['x'.repeat(4e5)] } })).status, 413);
});

test('a feed link opens one feed: reading, saving, sending and the zip', async () => {
  const api = '/api' + feedPath.replace('/f/', '/feed/'), f = (await ask('GET', api)).json;
  assert.ok(f.items.length > 5); assert.ok(f.friends.length); assert.equal((await ask('GET', api + '/saved.zip')).status, 404, 'nothing saved yet');
  const id = f.items[0].id; assert.equal((await ask('POST', api + '/heart', { body: { id, on: true } })).status, 200);
  const z = await ask('GET', api + '/saved.zip'); assert.equal(z.headers['content-type'], 'application/zip'); assert.equal(z.buf.subarray(0, 2).toString(), 'PK');
  assert.equal((await ask('POST', api + '/seen', { body: { ids: [id] } })).status, 200); assert.equal((await ask('GET', api)).json.items.find(x => x.id === id).seen, true);
  assert.equal((await ask('GET', '/api/feed/aaaaaaaaaaaaaaa')).status, 410);
});

test('videos can be played from any point', async () => {
  const f = (await ask('GET', '/api' + feedPath.replace('/f/', '/feed/'))).json, src = f.items.flatMap(x => x.media).find(m => m.kind === 'video').src;
  const all = await ask('GET', src), size = all.buf.length, part = async r => { const x = await ask('GET', src, { headers: { Range: r } }); return [x.status, x.headers['content-range'], x.buf.length]; };
  assert.deepEqual(await part('bytes=0-1'), [206, `bytes 0-1/${size}`, 2]); assert.deepEqual(await part('bytes=-10'), [206, `bytes ${size - 10}-${size - 1}/${size}`, 10]);
  assert.deepEqual(await part(`bytes=-${size * 2}`), [206, `bytes 0-${size - 1}/${size}`, size]); assert.equal((await part(`bytes=${size}-`))[0], 416);
  assert.equal((await ask('HEAD', src)).headers['content-length'], String(size));
});

test('searching, looking and following work from start to finish', async () => {
  const found = (await act('find', { q: 'penguin' })).json.found; assert.ok(found.length);
  const p = (await act('preview', { input: found[0].input })).json; assert.ok(p.items.length); assert.equal((await ask('GET', p.items[0].src)).status, 200);
  assert.equal((await ask('GET', p.items[0].src, { host: `192.168.1.20:${port}` })).status, 403);
  assert.ok((await act('creator_add', { input: found[0].input })).json.added > 0); assert.equal((await act('creator_add', { input: found[0].input })).status, 400, 'not twice');
  assert.match((await act('creator_add', { input: 'https://reddit.com/r/memes' })).json.error, /Reddit/);
});

test('browsers that hang up halfway don’t bring it down', async () => {
  const f = (await ask('GET', '/api' + feedPath.replace('/f/', '/feed/'))).json, paths = [...f.items.flatMap(x => x.media.map(m => m.src)), '/assets/feed.js', '/api/state', feedPath];
  await Promise.all(paths.map(p => new Promise(done => {
    const s = net.connect(port, '127.0.0.1', () => s.write(`GET ${p} HTTP/1.1\r\nHost: localhost:${port}\r\n\r\n`, () => setTimeout(() => s.resetAndDestroy(), 10)));
    s.on('error', () => {}); s.on('close', done);
  })));
  await new Promise(r => setTimeout(r, 100));
  assert.equal((await ask('GET', '/healthz')).text, 'ok'); assert.equal(child.exitCode, null);
});

test('a PIN locks managing, not feeds, and guessing gets slow', async () => {
  const pin = '2468', set = await ask('POST', '/api/pin', { body: { pin } }); assert.equal(set.status, 200);
  const mine = { headers: { Cookie: set.headers['set-cookie'][0].split(';')[0] } };
  assert.equal((await ask('GET', '/api/state', mine)).status, 200); assert.equal((await ask('GET', '/api/state')).status, 401); assert.match((await ask('GET', '/')).text, /Enter the PIN/); assert.equal((await ask('GET', feedPath)).status, 200);
  assert.ok(!JSON.stringify((await ask('GET', '/api/backup', mine)).json).includes('hash":"' + pin), 'backups don’t hold the PIN');
  assert.equal((await ask('POST', '/api/unlock', { body: { pin: '0000' } })).status, 403); const again = await ask('POST', '/api/unlock', { body: { pin } }); assert.equal(again.status, 200);
  for (let i = 0; i < 5; i++) await ask('POST', '/api/unlock', { body: { pin: '0000' } });
  assert.equal((await ask('POST', '/api/unlock', { body: { pin } })).status, 429, 'even the right one has to wait now');
  await ask('POST', '/api/lock', { body: {}, ...mine }); assert.equal((await ask('GET', '/api/state', mine)).status, 401);
});

test('feeds are sent small, and an unchanged one is a single line', async () => {
  const api = feedPath.replace('/f/', '/api/feed/'), plain = await ask('GET', api), small = await ask('GET', api, { headers: { 'Accept-Encoding': 'gzip, br' } });
  assert.equal(plain.headers['content-encoding'], undefined); assert.equal(small.headers['content-encoding'], 'gzip');
  assert.deepEqual(JSON.parse(zlib.gunzipSync(small.buf)), plain.json); assert.ok(small.buf.length < plain.buf.length / 2);
  assert.deepEqual((await ask('GET', api + '?have=' + plain.json.tag)).json, { same: true });
  const id = plain.json.items[0].id; await ask('POST', api + '/heart', { body: { id, on: !plain.json.items[0].saved } });
  const after = (await ask('GET', api + '?have=' + plain.json.tag)).json; assert.notEqual(after.tag, plain.json.tag); assert.equal(after.items.find(x => x.id === id).saved, !plain.json.items[0].saved);
});
