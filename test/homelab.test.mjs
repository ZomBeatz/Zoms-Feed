// The whole app, started the way you'd start it on a homelab server, with a pretend feed bridge
// on this computer standing in for RSSHub. Add people, add a bridge and a source, check, review,
// and open each person's feed, all over real http.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const jpg = n => Buffer.concat([Buffer.from('ffd8ffe000104a464946000101', 'hex'), Buffer.from([n])]);
let app, bridge, port, base, out = '';

const req = (p, { method = 'GET', body, headers = {} } = {}) => new Promise((resolve, reject) => {
  const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
  const r = http.request({ host: '127.0.0.1', port, path: p, method, headers: { ...(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}), ...headers } }, res => {
    const parts = []; res.on('data', c => parts.push(c));
    res.on('end', () => { const buf = Buffer.concat(parts); let json = null; try { json = JSON.parse(buf); } catch {} resolve({ status: res.statusCode, headers: res.headers, buf, json }); });
  });
  r.on('error', reject); r.end(data);
});
const act = async (name, body = {}) => { const r = await req('/api/act/' + name, { method: 'POST', body }); assert.equal(r.status, 200, `${name}: ${r.buf}`); return r.json; };

before(async () => {
  bridge = http.createServer((q, res) => {
    if (q.url === '/instagram/user/memes') {
      res.writeHead(200, { 'Content-Type': 'application/rss+xml' });
      return res.end(`<rss><channel><title>memes on Instagram</title><link>https://www.instagram.com/memes/</link>
        <item><title>first</title><guid>a</guid><pubDate>${new Date(Date.now() - 12e4).toUTCString()}</pubDate><description>&lt;img src="${base}/img/1.jpg"&gt;</description></item>
        <item><title>second</title><guid>b</guid><pubDate>${new Date(Date.now() - 6e4).toUTCString()}</pubDate><description>&lt;img src="${base}/img/2.jpg"&gt;</description></item></channel></rss>`);
    }
    const m = q.url.match(/^\/img\/(\d)\.jpg$/);
    if (m) { res.writeHead(200, { 'Content-Type': 'image/jpeg' }); return res.end(jpg(+m[1])); }
    res.writeHead(404); res.end();
  });
  await new Promise(r => bridge.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${bridge.address().port}`;
  port = 20000 + Math.floor(Math.random() * 20000);
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'zf-server-'));
  app = spawn(process.execPath, [path.join(ROOT, 'server/index.mjs'), '--port', String(port), '--data', data, '--lan', '--url', `http://homelab.lan:${port}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  app.stdout.on('data', c => { out += c; }); app.stderr.on('data', c => { out += c; });
  for (let i = 0; i < 50 && !out.includes('is running'); i++) await new Promise(r => setTimeout(r, 100));
  assert.match(out, /is running/);
});
after(() => { if (process.env.ZF_DEBUG) console.error(out); app?.kill(); bridge?.close(); });

test('a server with no screen prints the link to manage it from another device', async () => {
  const key = out.match(/\?key=([\w-]+)/)?.[1];
  assert.ok(key, out);
  assert.match(out, new RegExp(`http://homelab.lan:${port}/\\?key=`));
  // From another device (here: a reverse proxy saying so), managing needs that key.
  const away = { 'X-Forwarded-For': '192.168.1.50', Host: `homelab.lan:${port}` };
  assert.equal((await req('/api/state', { headers: away })).status, 403);
  const login = await req('/?key=' + key, { headers: away });
  assert.equal(login.status, 302);
  const cookie = login.headers['set-cookie'][0].split(';')[0];
  assert.equal((await req('/api/state', { headers: { ...away, Cookie: cookie } })).status, 200);
});

test('only names on your own network are answered', async () => {
  assert.equal((await req('/', { headers: { Host: `homelab.lan:${port}` } })).status, 200);
  assert.equal((await req('/', { headers: { Host: `nas:${port}` } })).status, 200);
  assert.equal((await req('/', { headers: { Host: `feed.home.arpa:${port}` } })).status, 200);
  assert.equal((await req('/', { headers: { Host: 'attacker.example' } })).status, 421);
  assert.equal((await req('/api/act/settings', { method: 'POST', body: {}, headers: { Origin: 'https://attacker.example' } })).status, 403);
});

test('people, a bridge, a source, review and feeds all work together', async () => {
  await act('person_add', { name: 'Zom', preset: 'me' });
  await act('person_add', { name: 'Kid', preset: 'kid' });
  let S = (await req('/api/state')).json;
  const [zom, kid] = S.people;
  assert.equal(zom.link.startsWith(`http://homelab.lan:${port}/f/`), true, 'feed links use the address phones use');
  await act('person_set', { id: kid.id, prefs: { quiet: '' } });

  // Without the bridge added, its address is refused.
  const refused = await req('/api/act/creator_add', { method: 'POST', body: { input: base + '/instagram/user/memes' } });
  assert.equal(refused.status, 400);
  assert.match(refused.json.error, /own network.*bridge/);

  await act('settings', { bridges: base });
  const added = await act('creator_add', { input: base + '/instagram/user/memes' });
  assert.equal(added.name, 'memes on Instagram');
  assert.equal(added.added, 2, added.error);

  S = (await req('/api/state')).json;
  assert.equal(S.waiting, 2, 'the curated kid’s posts wait for review');
  const mine = (await req('/api/feed/' + zom.link.split('/f/')[1])).json;
  assert.deepEqual(mine.items.map(i => i.text).sort(), ['first', 'second'], 'Everything gets them straight away');
  const pic = await req(mine.items[0].media[0].src);
  assert.equal(pic.status, 200);
  assert.equal(pic.headers['content-type'], 'image/jpeg');
  assert.equal(pic.buf[0], 0xff);

  const first = S.pending.find(x => x.text === 'first');
  await act('review', { id: first.id, ok: true, people: [kid.id] });
  await act('review', { id: S.pending.find(x => x.text === 'second').id, ok: false });
  const theirs = (await req('/api/feed/' + kid.link.split('/f/')[1])).json;
  assert.deepEqual(theirs.items.map(i => i.text), ['first']);
  assert.equal(theirs.items[0].link, '', 'no links out for a young kid');
  assert.equal(theirs.left, 4, 'five a day, one handed out');

  // Saving from the feed, and a feed link can't see anyone else's posts.
  const t = kid.link.split('/f/')[1];
  assert.equal((await req(`/api/feed/${t}/heart`, { method: 'POST', body: { id: theirs.items[0].id, on: true } })).status, 200);
  const other = mine.items.find(i => i.text === 'second');
  assert.equal((await req(`/api/feed/${t}/heart`, { method: 'POST', body: { id: other.id, on: true } })).status, 404);

  // Profiles: made from the feed link when that's allowed, and by the manager for a young kid.
  const z = zom.link.split('/f/')[1], src = S.creators[0].id, say = (who, body) => req(`/api/feed/${who}/profile`, { method: 'POST', body });
  assert.equal((await say(z, { name: 'Memes', src: [src] })).status, 200);
  assert.deepEqual((await req('/api/feed/' + z)).json.profiles.map(q => [q.name, q.src]), [['Memes', [src]]]);
  assert.equal((await say(t, { name: 'Memes', src: [src] })).status, 400);
  assert.equal((await act('profile', { person: kid.id, name: 'Memes', src: [src] })).name, 'Memes');
  assert.equal((await req('/api/feed/' + t)).json.profiles.length, 1);

  // Checking again brings nothing twice.
  const again = await act('pull', {});
  assert.equal(again.added, 0);

  // Every browser asks for these as soon as a page opens. They used to stop the whole app.
  for (const p of ['/manifest.webmanifest', `/f/${t}/manifest.webmanifest`]) {
    const m = await req(p);
    assert.equal(m.status, 200, p);
    assert.equal(m.headers['content-type'], 'application/manifest+json');
    assert.ok(JSON.parse(m.buf).icons.length);
  }
  assert.equal((await req('/api/state')).status, 200, 'still running');

  // The manager and feed pages and their scripts are served.
  for (const p of ['/', '/assets/manager.js', '/assets/feed.js', '/assets/zb.css', '/f/' + t, `/f/${t}/manifest.webmanifest`]) assert.equal((await req(p)).status, 200, p);
});

test('npm test runs every test file', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.test, 'node --test', 'a folder name after it runs nothing on some versions of Node');
});
