#!/usr/bin/env node
// Zom's Feed: a small web server on your own computer.
//   npm start                your real feed, saved in ./data
//   npm run demo             made-up demo, never goes online, thrown away when you stop it
// Options, after "npm start --":
//   --lan                    let phones, tablets and TVs on your Wi-Fi open feeds
//   --port 4870              use another port
//   --data ./data            keep everything in another folder
//   --open                   open the manager in your browser
//   --url http://homelab.lan:4870   the address other devices use, for links and codes
//   --cert file --key file   serve over https with your own certificate
//   --reset-pin              forget the manager PIN
// These also work as ZOMS_FEED_LAN=1, ZOMS_FEED_PORT, ZOMS_FEED_DATA and ZOMS_FEED_URL.
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { pipeline, Readable } from 'node:stream';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openStore } from './store.mjs';
import { Feed } from './feed.mjs';
import { zip } from './zip.mjs';
import * as sources from './sources.mjs';
import { VERSION } from './net.mjs';
import { demoSource, seedDemo } from './demo.mjs';

const HERE = fileURLToPath(import.meta.url), ROOT = path.dirname(path.dirname(HERE)), WEB = path.join(ROOT, 'web');
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i < 0 ? dflt : args[i + 1]; };
const flag = name => args.includes('--' + name);
const quit = msg => { console.error(msg); process.exit(1); };
if (flag('help')) { console.log(fs.readFileSync(HERE, 'utf8').split('\n').slice(1, 13).map(l => l.replace(/^\/\/ ?/, '')).join('\n')); process.exit(0); }

const DEMO = flag('demo');
const LAN = flag('lan') || /^(1|true|yes)$/i.test(process.env.ZOMS_FEED_LAN || '');
const PORT = +opt('port', process.env.ZOMS_FEED_PORT || process.env.PORT || (DEMO ? 4871 : 4870));
if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) quit('That port isn’t a number from 0 to 65535.');
const DATA = DEMO ? fs.mkdtempSync(path.join(os.tmpdir(), 'zoms-feed-demo-')) : path.resolve(opt('data', process.env.ZOMS_FEED_DATA || path.join(ROOT, 'data')));
// The address phones and other computers use to reach this one, when its Wi-Fi address isn't right:
// a name like http://homelab.lan:4870, or the address of a reverse proxy in front of it.
const PUBLIC = (() => {
  const v = opt('url', process.env.ZOMS_FEED_URL || ''); if (!v) return '';
  try { const u = new URL(v); if (/^https?:$/.test(u.protocol)) return u.origin; } catch {}
  quit(`--url should look like http://homelab.lan:${PORT}`);
})();
const CERT = opt('cert'), KEY = opt('key');
if (!CERT !== !KEY) quit('Use --cert and --key together.');

let store;
try { store = openStore(DATA); } catch (e) { quit(`Can't use the data folder ${DATA}: ${e.message}`); }
if (flag('reset-pin') && store.data.pin) { store.data.pin = null; store.saveNow(); console.log('The manager PIN is gone.'); }
const feed = Feed(store, DEMO ? demoSource() : sources);
if (DEMO) await seedDemo(store, feed); else store.sweep();

// ---------- who may do what ----------
// Managing works from this computer. From another device it needs the manager link (it holds a key).
// With a PIN set, both need the PIN too. A feed link (/f/...) only opens that one person's feed.
const equal = (a, b) => { const h = s => crypto.createHash('sha256').update(String(s)).digest(); return crypto.timingSafeEqual(h(a), h(b)); };
const cookie = (req, name) => (req.headers.cookie || '').split(/;\s*/).map(c => c.split('=')).find(([k]) => k === name)?.[1] || '';
const hostName = req => String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
const localName = h => h === 'localhost' || h.endsWith('.localhost') || h === '127.0.0.1' || h === '::1';
// Something passing requests along (a proxy or a tunnel) also connects from this computer, but isn't you.
const here = req => /^(::ffff:)?127\.|^::1$/.test(req.socket.remoteAddress || '') && localName(hostName(req)) && !['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-real-ip', 'cf-connecting-ip'].some(k => req.headers[k]);
const hasKey = req => here(req) || equal(cookie(req, 'zf_key'), store.data.managerKey);
// Names that only exist on your own network. Anything else is refused, so a website can't point a
// name it owns at this computer and talk to Zom's Feed through your browser.
const NEARBY = /^[a-z0-9-]+$|\.(local|lan|home|home\.arpa|internal|localdomain|intranet)$/, OUTSIDE = PUBLIC && new URL(PUBLIC).hostname.replace(/^\[|\]$/g, '');
const hostOK = req => { const h = hostName(req); return localName(h) || /^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(':') || (OUTSIDE && h === OUTSIDE) || (LAN && NEARBY.test(h)); };
const sameOrigin = req => !req.headers.origin || req.headers.origin.replace(/^https?:\/\//, '') === req.headers.host || (PUBLIC && req.headers.origin === PUBLIC);

// The PIN is only kept scrambled. After a few wrong tries it makes you wait, longer each time.
const scramble = (pin, salt) => crypto.scryptSync(String(pin), salt, 32).toString('base64url');
const unlocked = new Map(); let wrong = 0, waitUntil = 0;
const DAYS = 864e5;
const isOpen = req => !store.data.pin || (unlocked.get(cookie(req, 'zf_pin')) || 0) > Date.now();
const isManager = req => hasKey(req) && isOpen(req);
const stop = (msg, status = 400) => { throw Object.assign(new Error(msg), { status }); };
function checkPin(pin) {
  const left = Math.ceil((waitUntil - Date.now()) / 1000); if (left > 0) stop(`Too many tries. Wait ${left} second${left === 1 ? '' : 's'}.`, 429);
  if (equal(scramble(pin, store.data.pin.salt), store.data.pin.hash)) { wrong = 0; return; }
  if (++wrong >= 5) waitUntil = Date.now() + Math.min(3600, 15 * 2 ** (wrong - 5)) * 1000;
  stop('That’s not the PIN.', 403);
}
const sameSite = req => `Path=/; HttpOnly; SameSite=Strict${req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`;
function unlock(req) {
  for (const [k, t] of unlocked) if (t < Date.now()) unlocked.delete(k);
  const id = crypto.randomBytes(24).toString('base64url'); unlocked.set(id, Date.now() + 7 * DAYS);
  return { 'Set-Cookie': `zf_pin=${id}; ${sameSite(req)}; Max-Age=${7 * 86400}` };
}

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', mp4: 'video/mp4', webm: 'video/webm', json: 'application/json', webmanifest: 'application/manifest+json', txt: 'text/plain; charset=utf-8', zip: 'application/zip' };
const HEAD = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Robots-Tag': 'noindex, nofollow', // a private app on your own computer, never for search engines
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};
function send(res, status, body, type = 'json', extra = {}) {
  if (res.destroyed) return;
  if (res.headersSent) return res.destroy();
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body), head = { ...HEAD, 'Content-Type': TYPES[type] || 'application/octet-stream', 'Cache-Control': 'no-store', ...extra };
  // A full feed is mostly text and shrinks to about a fifth, which phones on weak Wi-Fi notice.
  if (type === 'json' && data.length > 2000 && /\bgzip\b/.test(res.req.headers['accept-encoding'] || '')) return zlib.gzip(data, { level: 5 }, (err, small) => {
    if (res.destroyed || res.headersSent) return;
    res.writeHead(status, err ? head : { ...head, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' }); res.end(err ? data : small);
  });
  res.writeHead(status, head); res.end(data);
}
// Sends a stream. If the file disappears halfway, or the browser has already moved on, only this
// answer breaks off, not the whole app.
const pour = (from, res) => { if (res.destroyed || res.writableEnded) return from.destroy(); pipeline(from, res, () => {}); };
// Serves a file, with byte ranges so videos can seek and play on iPhones.
function file(res, p, cache, req) {
  fs.stat(p, (err, st) => {
    if (res.destroyed) return;
    if (err || !st.isFile()) return send(res, 404, 'Not found', 'txt');
    const tag = `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`, head = { ...HEAD, 'Content-Type': TYPES[path.extname(p).slice(1)] || 'application/octet-stream', 'Cache-Control': cache, 'Accept-Ranges': 'bytes', ETag: tag };
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, head); return res.end(); }
    const m = String(req.headers.range || '').match(/^bytes=(\d*)-(\d*)$/);
    let a = 0, b = st.size - 1, part = false;
    if (m && (m[1] || m[2]) && (!req.headers['if-range'] || req.headers['if-range'] === tag)) {
      part = true;
      if (m[1]) { a = +m[1]; if (m[2]) b = Math.min(+m[2], b); } else a = Math.max(0, st.size - +m[2]);
      if (a > b || a >= st.size) { res.writeHead(416, { ...HEAD, 'Content-Range': `bytes */${st.size}` }); return res.end(); }
    }
    res.writeHead(part ? 206 : 200, { ...head, 'Content-Length': Math.max(0, b - a + 1), ...(part && { 'Content-Range': `bytes ${a}-${b}/${st.size}` }) });
    if (req.method === 'HEAD' || !st.size) return res.end();
    pour(fs.createReadStream(p, { start: a, end: b }), res);
  });
}
const asset = (req, res, name) => file(res, path.join(WEB, name), 'no-cache', req);
async function body(req, max) {
  let size = 0; const parts = [];
  if (+req.headers['content-length'] > max) stop('That’s too big to send.', 413);
  for await (const c of req) { size += c.length; if (size > max) stop('That’s too big to send.', 413); parts.push(c); }
  let b; try { b = JSON.parse(Buffer.concat(parts).toString() || '{}'); } catch { stop('Bad request.'); }
  return b && typeof b === 'object' && !Array.isArray(b) ? b : stop('Bad request.');
}
// Links for other devices use this computer's Wi-Fi address, since "localhost" only works here.
const SKIP = /^(docker|br-|veth|virbr|vmnet|vboxnet|tun|tap|wg|tailscale|zt|utun)/i; // not Wi-Fi: virtual machines, containers and VPNs
const lanIp = () => { const all = Object.entries(os.networkInterfaces()).flatMap(([n, l]) => l.map(i => ({ ...i, n }))).filter(i => i.family === 'IPv4' && !i.internal); return (all.find(i => !SKIP.test(i.n)) || all[0])?.address; };
const scheme = CERT ? 'https' : 'http';
let port = PORT;
const base = req => PUBLIC || (LAN && localName(hostName(req)) && lanIp() ? `${scheme}://${lanIp()}:${port}` : `${scheme}://${req.headers.host}`);

// A home screen icon opens the feed, or the manager, as its own app.
const manifest = (res, name, start) => send(res, 200, { name, short_name: name.length > 12 ? 'Zom’s Feed' : name, id: start, start_url: start, scope: start, display: 'standalone', background_color: '#14161c', theme_color: '#14161c',
  icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }] }, 'webmanifest');
const BIG = { upload: 85e6, restore: 20e6, opml: 5e6 };

async function answer(req, res) {
  if (!hostOK(req)) return send(res, 421, 'Zom’s Feed doesn’t answer to that name. Start it with --url and the address you use.', 'txt');
  const url = new URL(req.url, 'http://x'), p = url.pathname, get = req.method === 'GET' || req.method === 'HEAD', post = req.method === 'POST';
  if (!get && !post) return send(res, 405, { error: 'Not allowed.' }, 'json', { Allow: 'GET, HEAD, POST' });
  if (post && (!sameOrigin(req) || !String(req.headers['content-type']).startsWith('application/json'))) return send(res, 403, { error: 'Not allowed.' });
  let m;

  // Shared files and pictures
  if (get) {
    if (p.startsWith('/assets/')) return asset(req, res, path.basename(p));
    if (p.startsWith('/img/')) return file(res, store.imagePath(p.slice(5)), 'private, max-age=31536000, immutable', req);
    if (p === '/healthz') return send(res, 200, 'ok', 'txt');
    if (p === '/robots.txt') return send(res, 200, 'User-agent: *\nDisallow: /\n', 'txt');
    if (p === '/favicon.ico' || p === '/icon.svg') return asset(req, res, 'icon.svg');
    if (/^\/(icon-192|icon-512|apple-touch-icon)\.png$/.test(p)) return asset(req, res, p.slice(1));
    if ((m = p.match(/^\/f\/([\w-]{10,})\/manifest\.webmanifest$/))) { const n = feed.nameFor(m[1]); return manifest(res, `${n === 'You' ? 'My' : n + '’s'} Zom’s Feed`, `/f/${m[1]}`); }
    if (p === '/manifest.webmanifest') return manifest(res, 'Zom’s Feed manager', '/');
    if (/^\/f\/[\w-]{10,}$/.test(p)) return asset(req, res, 'feed.html');
  }

  // One person's feed
  if ((m = p.match(/^\/api\/feed\/([\w-]{10,})(?:\/(heart|hide|ask|seen|send|profile|saved\.zip))?$/))) {
    if (get && !m[2]) {
      // Feeds left open look for news every few minutes. When there's none, the answer is one short line.
      const data = JSON.stringify({ ...feed.feed(m[1]), demo: DEMO, version: VERSION }), tag = crypto.createHash('sha1').update(data).digest('base64url').slice(0, 16);
      return send(res, 200, url.searchParams.get('have') === tag ? { same: true } : `{"tag":"${tag}",${data.slice(1)}`);
    }
    if (get && m[2] === 'saved.zip') {
      const { name, files } = feed.savedFiles(m[1]); if (!files.length) stop('Nothing saved yet.', 404);
      res.writeHead(200, { ...HEAD, 'Content-Type': TYPES.zip, 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="zoms-feed-saved.zip"; filename*=UTF-8''${encodeURIComponent(`${name} saved memes.zip`)}` });
      return req.method === 'HEAD' ? res.end() : pour(Readable.from(zip(files)), res);
    }
    if (post && m[2] && m[2] !== 'saved.zip') return send(res, 200, feed.viewer(m[1], m[2], await body(req, 3e5)));
  }

  // Managing
  if (p === '/' && get) {
    if (url.searchParams.has('key') && equal(url.searchParams.get('key'), store.data.managerKey)) return send(res, 302, '', 'txt', { Location: '/', 'Set-Cookie': `zf_key=${store.data.managerKey}; ${sameSite(req)}; Max-Age=31536000` });
    return asset(req, res, !hasKey(req) ? 'locked.html' : isOpen(req) ? 'manager.html' : 'pin.html');
  }
  if (p === '/api/unlock' && post && hasKey(req)) { const b = await body(req, 1e3); if (store.data.pin) checkPin(b.pin); return send(res, 200, {}, 'json', unlock(req)); }
  if (p.startsWith('/api/') || p.startsWith('/peek/')) {
    if (!hasKey(req)) return send(res, 403, { error: 'Open the manager link from the computer running Zom’s Feed.' });
    if (!isOpen(req)) return send(res, 401, { error: 'Enter the PIN first.' });
    if (get && p.startsWith('/peek/')) { const x = feed.peek(p.slice(6)); return x ? send(res, 200, x.buf, x.ext, { 'Cache-Control': 'private, max-age=600' }) : send(res, 404, 'Not found', 'txt'); }
    if (p === '/api/state' && get) return send(res, 200, { ...feed.state(base(req), { src: url.searchParams.get('src') || '', q: url.searchParams.get('q') || '' }), version: VERSION, demo: DEMO, lan: LAN, secure: (PUBLIC || scheme).startsWith('https'), pin: !!store.data.pin, managerLink: `${base(req)}/?key=${store.data.managerKey}`, dataDir: DEMO ? '' : DATA });
    if (p === '/api/backup' && get) return send(res, 200, feed.backup(), 'json', { 'Content-Disposition': `attachment; filename="zoms-feed-backup-${new Date().toLocaleDateString('en-CA')}.json"` });
    if (p === '/api/lock' && post) { unlocked.delete(cookie(req, 'zf_pin')); return send(res, 200, {}); }
    if (p === '/api/pin' && post) {
      const { now: old, pin } = await body(req, 1e3);
      if (store.data.pin) checkPin(old ?? '');
      if (pin && !/^\d{4,12}$/.test(pin)) stop('Use 4 to 12 digits.');
      const salt = crypto.randomBytes(16).toString('base64url');
      store.data.pin = pin ? { salt, hash: scramble(pin, salt) } : null; unlocked.clear(); store.save();
      return send(res, 200, {}, 'json', pin ? unlock(req) : {});
    }
    // A new manager link, for when the old one got into the wrong hands. This device keeps working.
    if (p === '/api/newkey' && post) { store.data.managerKey = store.token(); store.save(); return send(res, 200, {}, 'json', { 'Set-Cookie': `zf_key=${store.data.managerKey}; ${sameSite(req)}; Max-Age=31536000` }); }
    if (post && (m = p.match(/^\/api\/act\/([a-z_]+)$/))) return send(res, 200, await feed.act(m[1], await body(req, BIG[m[1]] || 1e6)));
  }
  send(res, 404, p.startsWith('/api/') ? { error: 'Not found.' } : 'Not found', p.startsWith('/api/') ? 'json' : 'txt');
}
const handle = (req, res) => answer(req, res).catch(e => {
  if (!e.status && e.code !== 'ECONNRESET') console.error(e);
  send(res, e.status || 500, { error: e.status ? e.message : 'Something went wrong on the computer running Zom’s Feed.' });
});
let server;
try { server = CERT ? https.createServer({ cert: fs.readFileSync(CERT), key: fs.readFileSync(KEY) }, handle) : http.createServer(handle); } catch (e) { quit(`Can't use that certificate: ${e.message}`); }

// Check for new posts on a timer, as often as the house rules say.
const tick = () => {
  if (DEMO || feed.pulling || !store.data.creators.length) return;
  if (Date.now() - store.data.lastPull >= store.data.settings.hours * 36e5) feed.pull(undefined, { auto: true }).then(r => r.added && console.log(`${new Date().toLocaleTimeString()}  ${r.added} new post${r.added === 1 ? '' : 's'}`)).catch(e => console.error('Check failed:', e.message));
};

server.on('error', e => quit(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Zom's Feed may be running already. If not, try --port ${PORT + 2}.` : e.message));
server.listen(PORT, LAN ? undefined : '127.0.0.1', () => {
  port = server.address().port;
  const home = `${scheme}://localhost:${port}/`, ip = lanIp(), where = PUBLIC || (LAN && ip ? `${scheme}://${ip}:${port}` : '');
  console.log(`\nZom's Feed ${VERSION} ${DEMO ? 'demo ' : ''}is running.\n\n  Manage it here:           ${home}`);
  // A server with no screen (a homelab box, Docker) needs this link to be managed at all.
  if (where) console.log(`  Manage from elsewhere:    ${where}/?key=${store.data.managerKey}\n                            Keep that link to yourself. It can change everything.`);
  if (LAN && !PUBLIC && fs.existsSync('/.dockerenv')) console.log('  Running in Docker? Set ZOMS_FEED_URL to the address your phone uses, like http://192.168.1.20:4870');
  if (!LAN) console.log('  Only this computer can open it. Add --lan for phones, tablets and TVs on your Wi-Fi.');
  console.log(DEMO ? '\n  Demo: made-up data, nothing goes online, everything is thrown away when you stop it.' : `\n  Data folder: ${DATA}`);
  console.log('  Stop it with Ctrl+C.\n');
  if (flag('open')) { const [cmd, ...a] = process.platform === 'darwin' ? ['open', home] : process.platform === 'win32' ? ['cmd', '/c', 'start', '', home] : ['xdg-open', home]; spawn(cmd, a, { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); }
  // Old posts are cleared every hour too, even when nothing new is coming in.
  setInterval(() => { try { feed.tidy(); store.save(); } catch (e) { console.error('Clearing out failed:', e.message); } }, 36e5).unref();
  setInterval(tick, 5 * 60e3).unref(); setTimeout(tick, 3000).unref();
});

const end = () => {
  try { if (DEMO) fs.rmSync(DATA, { recursive: true, force: true }); else store.saveNow(); } catch (e) { console.error(e.message); }
  process.exit(0);
};
process.on('SIGINT', end); process.on('SIGTERM', end); process.on('SIGHUP', end);
