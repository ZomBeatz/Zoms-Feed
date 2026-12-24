// Zom's Feed itself, running on the phone. The rules and the service readers are the same files the
// computer version uses (server/ becomes core/ when the app is built). This part stands in for
// the web server: it answers the pages, keeps the data, and looks for new posts while the app is open.
// It runs in a worker, so reading and sorting never gets in the way of swiping.
import { Buffer } from './node/buffer.js';
import crypto from './node/crypto.js';
import { Feed } from './core/feed.mjs';
import * as sources from './core/sources.mjs';
import * as net from './core/net.mjs';
import { openStore } from './store.js';

let netKnown; const connection = new Promise(done => { netKnown = done; });
let app = null, feed, store, D, ready, watching = null, online = true, metered = false, waiting = [], told = '', blobs = [];
const kept = new WeakMap();       // a downloaded file -> the copy the app already has on disk
const tell = msg => postMessage(msg), toApp = (verb, text) => app.postMessage(verb + '\n' + (text ?? ''));

// ---- going online ----
// The app does the downloading (Net.java) and puts the file on the phone under a temporary name. If it's
// a picture or video it waits there, so keeping it is only a new name. Anything else was just for reading.
const asked = new Map(), comeBack = []; let nth = 0, away = false, changedAt = 0;
net.setTransport(async (url, { max, accept, deadline = Date.now() + 6e4 }) => {
  const patience = Math.max(1000, deadline - Date.now()); let id, r;
  for (let tries = 0; ; tries++) {
    const at = Date.now(); id = 'g' + ++nth;
    r = await new Promise(done => { asked.set(id, done); toApp('get', JSON.stringify({ id, u: url, a: accept, m: max, t: patience })); });
    // Android cuts off apps you've switched away from, and every download breaks off when you walk out
    // of your Wi-Fi. That's no reason to blame the site: it waits until things are back, then tries again.
    const cut = () => away || changedAt > at - 8000; // a new connection also needs a few seconds to find sites
    if (['broke', 'down', 'lost'].includes(r.why) && !cut()) await new Promise(go => setTimeout(go, 1500)); // word of the switch can come a moment later
    if (!r.why || tries > 3 || !cut()) break;
    if (away) await new Promise(go => comeBack.push(go)); else await new Promise(go => setTimeout(go, online ? 1500 : 5000));
  }
  if (!r.file) return r;
  let body; try { body = await read(id); } catch { return { why: 'broke' }; }
  if (net.sniff(body)) kept.set(body, id); else toApp('forget', id);
  return { ...r, body };
});
async function read(id) { const r = await fetch('/new?id=' + id); if (!r.ok) throw new Error('Gone'); return Buffer.from(await r.arrayBuffer()); }

// ---- starting up ----
async function start() {
  store = await openStore({ send: toApp, idOf: buf => kept.get(buf), trouble: why => tell({ trouble: why }) });
  D = store.data; D.phone = { wifi: true, ...D.phone };
  feed = Feed(store, sources);
  await store.sweep(); feed.tidy();
  setInterval(look, 60e3); setInterval(() => { feed.tidy(); toApp('tidy'); }, 36e5);
  connection.then(look); // not before the app has said whether this is Wi-Fi
}
// The app is made for one person: you.
const me = () => D.people[0];
// How a new feed starts out here. Phones have less room than computers.
const ROOM = { cap: 500, videoMax: 20, perCheck: 10 };

// ---- looking for new posts ----
const stale = () => me() && D.creators.length && (Date.now() - D.lastPull >= D.settings.hours * 36e5 || D.creators.some(c => !c.pulled && c.trust !== 'paused'));
const mayLook = () => online && !away && !(metered && D.phone.wifi);
// Phones lose their connection all the time, in elevators and on trains. Sources that only failed because
// of that get another try soon, a couple of times, instead of waiting for the next round.
const unlucky = () => D.creators.filter(c => c.net && c.error && c.fails < 3 && c.trust !== 'paused' && Date.now() - c.pulled > 5 * 60e3);
function look() {
  if (watching || !me() || feed.pulling || !mayLook()) return;
  if (stale()) feed.pull(undefined, { auto: true }).catch(() => {});
  else { const again = unlucky(); if (!again.length) return; (async () => { for (const c of again) if (mayLook()) await feed.pull(c.id).catch(() => {}); })(); }
  follow();
}
// Tells the pages how a check is going, and when there's something new to show.
let had = 0, last = 0;
function follow() {
  if (watching) return; had = D.posts.length; last = 0;
  watching = setInterval(() => {
    const s = feed.state(), p = s.progress, n = D.posts.length;
    if (n !== had && (!s.pulling || Date.now() - last > 2500)) { had = n; last = Date.now(); tell({ news: true }); }
    status(s.pulling, p);
    if (!s.pulling) { clearInterval(watching); watching = null; tell({ news: true, done: s.lastResult || {} }); }
  }, 500);
  status(true);
}
function status(busy = !!watching, p = null) {
  const s = { busy, done: p?.done || 0, total: p?.total || 0, online, waiting: !busy && online && metered && D.phone.wifi && !!stale() }, key = JSON.stringify(s);
  if (key !== told) { told = key; tell({ status: s }); }
}

// ---- answering the pages ----
const fail = (msg, status = 400) => { throw Object.assign(new Error(msg), { status }); };
async function answer(path, b) {
  const url = new URL(path, 'http://x'), p = url.pathname, m = p.match(/^\/api\/feed\/([\w-]{10,})(?:\/([a-z]+))?$/);
  if (m && !m[2]) {
    const data = { ...feed.feed(m[1]), version: net.VERSION }, tag = crypto.createHash('sha1').update(JSON.stringify(data)).digest('base64url').slice(0, 16);
    return url.searchParams.get('have') === tag ? { same: true } : { tag, ...data };
  }
  if (m) return feed.viewer(m[1], m[2], b);
  if (p === '/api/me') return { token: me()?.token || '' };
  if (p === '/api/state') return { ...feed.state(), version: net.VERSION, phone: D.phone, metered, online };
  if (p === '/api/backup') return feed.backup();
  if (p === '/api/phone') { D.phone.wifi = !!b.wifi; store.save(); look(); status(); return {}; }
  const act = p.match(/^\/api\/act\/([a-z_]+)$/)?.[1]; if (!act) fail('Not found.', 404);
  if (act === 'start') { Object.assign(D.settings, ROOM); const r = await feed.act('start', { ...b, name: 'You', preset: 'me' }); D.lastPull = Date.now(); follow(); return r; }
  if (act === 'restore') { const r = await feed.act('restore', b); justMe(); store.save(); D.lastPull = 0; look(); return { ...r, sources: D.creators.length }; }
  if (act === 'pull' && !online) fail('There’s no internet connection right now.');
  const r = await feed.act(act, b);
  if (['pull', 'creator_add', 'creator_add_many', 'opml', 'creator_set', 'profile'].includes(act)) follow();
  // Pictures from a source you're only looking at are never saved. The page gets them straight from memory.
  if (act === 'preview') { blobs.forEach(u => URL.revokeObjectURL(u)); blobs = []; for (const x of r.items) { const f = feed.peek(x.src.slice(6)); if (f) blobs.push(x.src = URL.createObjectURL(new Blob([f.buf]))); } }
  return r;
}
// A backup from a computer can hold a whole household. Here it becomes your feed: yours if there's one
// called You, or else the first. Folders and home servers stay behind on the computer.
function justMe() {
  const p = D.people.find(x => x.name === 'You') || D.people.find(x => x.mode === 'open') || D.people[0]; if (!p) fail('There’s nobody in that backup.');
  D.people = [p]; p.name = 'You'; p.mode = 'open'; p.prefs = { ...p.prefs, send: false, ask: false, links: true, filters: true, profiles: true, hide: true, save: true };
  D.creators = D.creators.filter(c => c.people.includes(p.id) && sources.KINDS[c.type]); for (const c of D.creators) { c.people = [p.id]; if (c.trust === 'auto') c.trust = 'review'; }
  for (const q of p.profiles) q.src = q.src.filter(id => D.creators.some(c => c.id === id));
  Object.assign(D.settings, { bridges: [], cap: Math.min(D.settings.cap, 2000), ai: { ...D.settings.ai, on: false, url: '' }, ...(D.settings.nsfw === 'hold' && { nsfw: 'drop' }) }); D.asks = [];
}
// Something shared to Zom's Feed from another app: pictures and videos go into your feed, a link is for the page.
async function shared({ files = [], text = '' }) {
  if (!me()) return tell({ say: 'Set up your feed first, then share it again.' });
  let n = 0, why = '';
  for (const id of files) try {
    const buf = await read(id);
    store.known(crypto.createHash('sha1').update(buf).digest('hex').slice(0, 20), id);
    await feed.act('upload', { data: buf.toString('base64'), people: [me().id], text: /^https?:\S+$/.test(text) ? '' : text }); n++;
  } catch (e) { why = e.message; }
  if (n) tell({ news: true }); tell({ say: n ? `Added to your feed${why ? `. One didn’t work: ${why}` : ''}` : why || 'Couldn’t read that.' });
}

// ---- messages from the page and from the app ----
async function heard({ id, path, data }) {
  if (!feed) return waiting.push({ id, path, data });
  // The pages get a copy, never the real thing. Making it from text also leaves out anything that can't be sent.
  try { tell({ id, value: JSON.parse(JSON.stringify(await answer(path, data || {}) ?? {})) }); }
  catch (e) { if (!e.status && !e.user) console.error(e); tell({ id, error: e.status || e.user ? e.message : 'Something went wrong. Try again.', status: e.status || 500 }); }
}
function appSaid(text) {
  const [verb, rest] = [text.slice(0, text.indexOf('\n')), text.slice(text.indexOf('\n') + 1)];
  if (verb === 'net') { changedAt = Date.now(); online = rest !== 'off'; metered = rest === 'metered'; netKnown(); if (feed) { look(); status(); } }
  else if (verb === 'away') { away = true; store?.flush(); }
  else if (verb === 'back') { away = false; changedAt = Date.now(); comeBack.splice(0).forEach(go => go()); if (feed) look(); }
  else if (verb === 'shared') ready.then(() => shared(JSON.parse(rest)));
  else if (verb === 'saved') store?.saved(rest);
  else if (verb === 'got') { const r = JSON.parse(rest); asked.get(r.id)?.(r); asked.delete(r.id); }
}
onmessage = e => {
  if (!e.data.app) return heard(e.data);
  app = e.ports[0]; app.onmessage = m => appSaid(m.data);
  ready = start().then(() => { tell({ ready: true }); status(); for (const w of waiting.splice(0)) heard(w); }, err => { console.error(err); tell({ broken: String(err?.message || err) }); });
};
