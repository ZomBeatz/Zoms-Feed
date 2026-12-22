#!/usr/bin/env node
// Zom's Feed: a small web server on your own computer.
//   node server/index.mjs            your real feed, saved in ./data
//   node server/index.mjs --demo     made-up demo, never goes online, thrown away when you stop it
// Options: --port 4870  --data ./data  --lan (let phones and tablets on your Wi-Fi open feeds)
//          --url http://homelab.lan:4870 (the address other devices use, for links and QR codes)
// Each option can also be set with ZOMS_FEED_PORT, ZOMS_FEED_DATA, ZOMS_FEED_LAN=1 and ZOMS_FEED_URL.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './store.mjs';
import { Feed } from './feed.mjs';
import * as sources from './sources.mjs';
import { sniff, VERSION } from './net.mjs';
import { demoSource, seedDemo } from './demo.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const WEB = path.join(ROOT, 'web');
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i < 0 ? dflt : args[i + 1]; };
const flag = name => args.includes('--' + name);
if (flag('help')) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 8).map(l => l.replace(/^\/\/ ?/, '')).join('\n')); process.exit(0); }

const env = process.env;
const DEMO = flag('demo');
const LAN = flag('lan') || /^(1|true|yes)$/i.test(env.ZOMS_FEED_LAN || '');
const PORT = +opt('port', env.ZOMS_FEED_PORT || env.PORT || (DEMO ? 4871 : 4870));
// The address phones and other computers use to reach this one, when "localhost" or the Wi-Fi
// address isn't right: a name like http://homelab.lan:4870, or the address of a reverse proxy.
const PUBLIC = (() => {
  const v = opt('url', env.ZOMS_FEED_URL || ''); if (!v) return '';
  try { const u = new URL(v); if (!/^https?:$/.test(u.protocol)) throw 0; return u.origin; }
  catch { console.error(`--url should look like http://homelab.lan:${PORT}`); process.exit(1); }
})();
const DATA = DEMO ? fs.mkdtempSync(path.join(os.tmpdir(), 'zoms-feed-demo-')) : path.resolve(opt('data', env.ZOMS_FEED_DATA || path.join(ROOT, 'data')));

const store = openStore(DATA);
const feed = Feed(store, DEMO ? demoSource() : { ...sources, sniff });
if (DEMO) await seedDemo(store, feed);

// ---------- who may do what ----------
// Managing works from this computer. From another device it needs the manager link (it holds a key).
// A feed link (/f/...) only opens that one person's feed.
const loopback = a => a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
// A request passed along by a reverse proxy on this computer also comes from 127.0.0.1, so it
// only counts as "this computer" when no proxy says it came from somewhere else.
const proxied = req => !!(req.headers['x-forwarded-for'] || req.headers.forwarded || req.headers['x-real-ip']);
const cookie = (req, name) => (req.headers.cookie || '').split(/;\s*/).map(c => c.split('=')).find(([k]) => k === name)?.[1];
const isManager = req => (loopback(req.socket.remoteAddress) && !proxied(req)) || cookie(req, 'zf_key') === store.data.managerKey;
// Names that only exist on your own network. Anything else is refused, so a website can't point a
// name it owns at this computer and talk to Zom's Feed through your browser.
const LOCAL_NAME = /(^[a-z0-9-]+$)|\.(local|lan|home|home\.arpa|internal|localdomain|intranet)$/i;
const PUBLIC_HOST = PUBLIC && new URL(PUBLIC).hostname.replace(/^\[|\]$/g, '').toLowerCase();
const hostName = req => (req.headers.host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
const hostOK = req => { const h = hostName(req); return h === 'localhost' || h.endsWith('.localhost') || /^[\d.]+$/.test(h) || h.includes(':') || h === PUBLIC_HOST || (LAN && LOCAL_NAME.test(h)); };
const sameOrigin = req => !req.headers.origin || req.headers.origin.replace(/^https?:\/\//, '') === req.headers.host || (PUBLIC && req.headers.origin === PUBLIC);

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', mp4: 'video/mp4', webm: 'video/webm', json: 'application/json', webmanifest: 'application/manifest+json', txt: 'text/plain; charset=utf-8' };
const HEAD = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  'X-Robots-Tag': 'noindex, nofollow', // a private app on your own computer, never for search engines
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; media-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};
function send(res, status, body, type = 'json', extra = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { ...HEAD, 'Content-Type': TYPES[type] || 'application/octet-stream', 'Cache-Control': 'no-store', ...extra });
  res.end(data);
}
// Serves a file, with byte ranges so videos can seek and play on iPhones.
function file(res, p, cache = 'no-cache', req) {
  fs.stat(p, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found', 'html');
    const type = TYPES[path.extname(p).slice(1)] || 'application/octet-stream';
    const m = String(req?.headers.range || '').match(/^bytes=(\d*)-(\d*)$/);
    if (m && (m[1] || m[2])) {
      let a = m[1] ? +m[1] : st.size - +m[2], b = m[1] && m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1;
      if (a > b || a >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { ...HEAD, 'Content-Type': type, 'Cache-Control': cache, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${a}-${b}/${st.size}`, 'Content-Length': b - a + 1 });
      return fs.createReadStream(p, { start: a, end: b }).pipe(res);
    }
    res.writeHead(200, { ...HEAD, 'Content-Type': type, 'Cache-Control': cache, 'Accept-Ranges': 'bytes', 'Content-Length': st.size });
    fs.createReadStream(p).pipe(res);
  });
}
async function body(req) {
  let size = 0; const parts = [];
  for await (const c of req) { size += c.length; if (size > 85e6) throw Object.assign(new Error('That’s too big to send.'), { status: 413 }); parts.push(c); }
  try { return JSON.parse(Buffer.concat(parts).toString() || '{}'); } catch { throw Object.assign(new Error('Bad request.'), { status: 400 }); }
}
// Links for other devices use this computer's Wi-Fi address, since "localhost" only works here.
const lanIp = () => Object.values(os.networkInterfaces()).flat().find(i => i?.family === 'IPv4' && !i.internal)?.address;
const isLocalHost = h => h === 'localhost' || h.endsWith('.localhost') || h.startsWith('127.') || h === '::1';
// The address to put in links: the one you set with --url, or the one this page was opened with.
// Opened as "localhost" with --lan, links use this computer's Wi-Fi address so phones can open them.
const base = req => PUBLIC ? PUBLIC : LAN && isLocalHost(hostName(req)) && lanIp() ? `http://${lanIp()}:${PORT}` : `http://${req.headers.host}`;

const server = http.createServer(async (req, res) => {
  try {
    if (!hostOK(req)) return send(res, 421, 'Wrong address', 'html');
    const url = new URL(req.url, 'http://x'), p = url.pathname;
    if (req.method === 'POST' && (!sameOrigin(req) || !String(req.headers['content-type']).startsWith('application/json'))) return send(res, 403, { error: 'Not allowed.' });

    // Shared files and pictures
    if (p.startsWith('/assets/')) return file(res, path.join(WEB, path.basename(p)), 'no-cache');
    if (p.startsWith('/img/')) return file(res, store.imagePath(p.slice(5)), 'public, max-age=31536000, immutable', req);
    if (p === '/robots.txt') return send(res, 200, 'User-agent: *\nDisallow: /\n', 'txt');
    if (p === '/favicon.ico' || p === '/icon.svg') return file(res, path.join(WEB, 'icon.svg'), 'public, max-age=86400');
    if (/^\/(icon-192|icon-512|apple-touch-icon)\.png$/.test(p)) return file(res, path.join(WEB, p.slice(1)), 'public, max-age=86400');
    // Lets a feed, or the manager, be added to a home screen as its own app.
    const manifest = (name, start) => send(res, 200, { name, short_name: name.length > 12 ? 'Zom’s Feed' : name, start_url: start, scope: start, display: 'standalone', background_color: '#14161c', theme_color: '#14161c',
      icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }] }, 'webmanifest');
    let mf = p.match(/^\/f\/([\w-]{10,})\/manifest\.webmanifest$/);
    if (mf) { const n = feed.nameFor(mf[1]); return manifest(`${n === 'You' ? 'My' : n + '’s'} Zom’s Feed`, `/f/${mf[1]}`); }
    if (p === '/manifest.webmanifest') return manifest('Zom’s Feed manager', '/');

    // One person's feed
    let m = p.match(/^\/f\/([\w-]{10,})$/);
    if (m && req.method === 'GET') return file(res, path.join(WEB, 'feed.html'));
    m = p.match(/^\/api\/feed\/([\w-]{10,})(?:\/(heart|hide|ask))?$/);
    if (m) {
      if (req.method === 'GET' && !m[2]) return send(res, 200, { ...feed.feed(m[1]), demo: DEMO });
      if (req.method === 'POST' && m[2]) return send(res, 200, feed.viewer(m[1], m[2], await body(req)));
    }

    // Managing
    if (p === '/' && req.method === 'GET') {
      if (url.searchParams.get('key') === store.data.managerKey) return send(res, 302, '', 'html', { Location: '/', 'Set-Cookie': `zf_key=${store.data.managerKey}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000` });
      if (!isManager(req)) return file(res, path.join(WEB, 'locked.html'));
      return file(res, path.join(WEB, 'manager.html'));
    }
    if (p.startsWith('/api/')) {
      if (!isManager(req)) return send(res, 403, { error: 'Open the manager link from the computer running Zom’s Feed.' });
      if (p === '/api/state' && req.method === 'GET') return send(res, 200, { ...feed.state(base(req)), version: VERSION, demo: DEMO, lan: LAN, managerLink: `${base(req)}/?key=${store.data.managerKey}`, dataDir: DEMO ? '' : DATA });
      if (p === '/api/backup' && req.method === 'GET') return send(res, 200, feed.backup(), 'json', { 'Content-Disposition': `attachment; filename="zoms-feed-backup-${new Date().toLocaleDateString("en-CA")}.json"` });
      m = p.match(/^\/api\/act\/([a-z_]+)$/);
      if (m && req.method === 'POST') return send(res, 200, await feed.act(m[1], await body(req)));
    }
    send(res, 404, p.startsWith('/api/') ? { error: 'Not found.' } : 'Not found', p.startsWith('/api/') ? 'json' : 'html');
  } catch (e) {
    if (!e.status) console.error(e);
    // One bad request must never stop the whole app.
    if (res.headersSent) return res.destroy();
    try { send(res, e.status || 500, { error: e.status ? e.message : 'Something went wrong on the computer running Zom’s Feed.' }); } catch { res.destroy(); }
  }
});

// Check for new posts on a timer, as often as the house rules say.
const tick = () => {
  if (DEMO || feed.pulling || !store.data.creators.length) return;
  if (Date.now() - store.data.lastPull >= store.data.settings.hours * 36e5) feed.pull().then(r => r.added && console.log(`${new Date().toLocaleTimeString()}  ${r.added} new post(s)`)).catch(e => console.error('Check failed:', e.message));
};
setInterval(tick, 5 * 60e3).unref();
// Clear out old posts every hour too, even when nothing new is coming in.
setInterval(() => { try { feed.tidy(); store.save(); } catch (e) { console.error('Tidy failed:', e.message); } }, 60 * 60e3).unref();

server.listen(PORT, LAN ? '0.0.0.0' : '127.0.0.1', () => {
  const ip = lanIp(), where = PUBLIC || (LAN && ip ? `http://${ip}:${PORT}` : '');
  console.log(`\nZom's Feed ${DEMO ? 'demo ' : ''}is running.\n`);
  console.log(`  Manage it on this computer:   http://localhost:${PORT}/`);
  if (where) {
    console.log(`  Feeds on your network:        ${where}/`);
    // A server with no screen (a homelab box, Docker) needs this to be managed at all.
    console.log(`  Manage it from another device, open this once there (keep it private):\n    ${where}/?key=${store.data.managerKey}`);
    if (!PUBLIC && fs.existsSync('/.dockerenv')) console.log('  Running in Docker? Set ZOMS_FEED_URL to the address your phone uses, like http://192.168.1.20:4870');
  }
  console.log(DEMO ? '\n  Demo: made-up data, nothing goes online, everything is thrown away when you stop it.' : `\n  Data folder: ${DATA}`);
  console.log('  Stop it with Ctrl+C.\n');
  setTimeout(tick, 3000).unref();
});
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Try --port ${PORT + 2}.` : e.message); process.exit(1); });

const stop = () => {
  try { if (DEMO) fs.rmSync(DATA, { recursive: true, force: true }); else store.saveNow(); } catch {}
  process.exit(0);
};
process.on('SIGINT', stop); process.on('SIGTERM', stop);
