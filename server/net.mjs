// The only way Zom's Feed goes online. Every request:
// - is a plain GET over https, with no cookies, no passwords and no tokens, so it can't act as you;
// - refuses addresses on your own network (your router, this computer, other devices), checked on
//   every connection and every redirect, so a feed link can't be used to poke around your Wi-Fi;
// - has a time limit and a size limit.
// The one exception is servers you add yourself in Settings (a feed bridge like RSSHub, or your own
// AI server). Those exact addresses may be on your own network and may use plain http.
import https from 'node:https';
import http from 'node:http';
import dns from 'node:dns';
import net from 'node:net';
import zlib from 'node:zlib';

export const VERSION = '0.3.0';
const UA = `zoms-feed/${VERSION} (personal read-only meme reader)`;

export function isPublicIP(ip) {
  if (net.isIPv4(ip)) {
    const [a, b, c] = ip.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 198 && (b === 18 || b === 19)) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113) || a >= 224);
  }
  if (net.isIPv6(ip)) {
    const s = ip.toLowerCase();
    if (s.startsWith('::ffff:')) return isPublicIP(s.slice(7));
    return !(s === '::' || s === '::1' || s.startsWith('fc') || s.startsWith('fd') || s.startsWith('fe8') || s.startsWith('fe9') || s.startsWith('fea') || s.startsWith('feb') || s.startsWith('ff'));
  }
  return false;
}
// DNS answers are checked at the moment of connecting, so a name can't switch to a private address later.
function lookup(host, opts, cb) {
  dns.lookup(host, { ...opts, all: true }, (err, list) => {
    if (err) return cb(err);
    const ok = list.find(a => isPublicIP(a.address));
    if (!ok) return cb(Object.assign(new Error('That address is on a private network, so Zom’s Feed won’t open it.'), { code: 'EPRIVATE' }));
    opts.all ? cb(null, [ok]) : cb(null, ok.address, ok.family);
  });
}

export const userError = (msg, extra = {}) => Object.assign(new Error(msg), { user: true, ...extra });

// Servers you added yourself in Settings. Only these exact origins (scheme, name and port) skip the
// private network check, and only for that hop: a redirect somewhere else is checked as usual.
let trusted = new Set();
export function trust(urls = []) {
  trusted = new Set();
  for (const u of urls) { try { const o = new URL(u); if (/^https?:$/.test(o.protocol)) trusted.add(o.origin); } catch {} }
}
export const isTrusted = url => { try { return trusted.has(new URL(url).origin); } catch { return false; } };

// Tests swap this out so the whole app can be checked without going online.
let transport = null;
export function setTransport(fn) { transport = fn; }
async function fake(u, opts) {
  const r = await transport(u.href, opts);
  if (!r) throw userError('Couldn’t find that site. Check the address.');
  const code = r.status || 200;
  if (code !== 200) throw userError(code === 404 ? 'Nothing found at that address.' : code === 401 || code === 403 ? 'That site only shows this to people who are signed in.' : `That site answered with error ${code}.`, { status: code });
  const buf = Buffer.isBuffer(r.body) ? r.body : Buffer.from(typeof r.body === 'string' ? r.body : JSON.stringify(r.body));
  return buf.length > opts.max ? null : { buf, type: r.type || '', url: u.href };
}

export function get(url, { max = 3e6, accept = '*/*', hops = 4, timeout = 20000, deadline = Date.now() + 60000 } = {}) {
  return new Promise((done, fail) => {
    let stop;
    const resolve = v => { clearTimeout(stop); done(v); }, reject = e => { clearTimeout(stop); fail(e); };
    if (Date.now() > deadline) return reject(userError('That site took too long to answer.'));
    let u;
    try { u = new URL(url); } catch { return reject(userError('That isn’t a web address.')); }
    const mine = trusted.has(u.origin);
    if (u.protocol !== 'https:' && !(mine && u.protocol === 'http:')) return reject(userError('Only https addresses are allowed.'));
    if (u.username || u.password) return reject(userError('Addresses with a name or password in them aren’t allowed.'));
    if (!mine && net.isIP(u.hostname.replace(/^\[|\]$/g, '')) && !isPublicIP(u.hostname.replace(/^\[|\]$/g, ''))) return reject(userError('That address is on a private network, so Zom’s Feed won’t open it.'));
    if (transport) return fake(u, { max, accept, method: 'GET' }).then(resolve, reject);
    const req = (u.protocol === 'http:' ? http : https).get(u, { ...(mine ? {} : { lookup }), headers: { 'User-Agent': UA, Accept: accept, 'Accept-Encoding': 'gzip, deflate, br' }, timeout }, res => {
      const { statusCode: code, headers: h } = res;
      if (code >= 300 && code < 400 && h.location) {
        res.resume();
        if (hops <= 0) return reject(userError('That site sent Zom’s Feed around in circles.'));
        return resolve(get(new URL(h.location, u).href, { max, accept, hops: hops - 1, timeout, deadline }));
      }
      if (code !== 200) { res.resume(); return reject(userError(code === 404 ? 'Nothing found at that address.' : code === 401 || code === 403 ? 'That site only shows this to people who are signed in.' : code === 429 ? 'That site says we’re asking too often. Zom’s Feed will try again later.' : `That site answered with error ${code}.`, { status: code })); }
      if (+h['content-length'] > max) { res.destroy(); return resolve(null); }
      const enc = h['content-encoding'];
      const body = enc === 'gzip' ? res.pipe(zlib.createGunzip()) : enc === 'deflate' ? res.pipe(zlib.createInflate()) : enc === 'br' ? res.pipe(zlib.createBrotliDecompress()) : res;
      const parts = []; let size = 0, done = false;
      body.on('data', c => { size += c.length; if (size > max && !done) { done = true; res.destroy(); resolve(null); } else parts.push(c); });
      body.on('end', () => { if (!done) { done = true; resolve({ buf: Buffer.concat(parts), type: (h['content-type'] || '').split(';')[0].trim().toLowerCase(), url: u.href }); } });
      body.on('error', e => { if (!done) { done = true; reject(userError('The download broke off. Try again.')); } });
    });
    // No single request, slow trickle or not, may take longer than its deadline.
    stop = setTimeout(() => req.destroy(userError('That site took too long to answer.')), Math.max(1, deadline - Date.now()));
    req.on('timeout', () => req.destroy(userError('That site took too long to answer.')));
    req.on('error', e => reject(e.user ? e : e.code === 'EPRIVATE' ? userError(e.message) : e.code === 'ENOTFOUND' ? userError('Couldn’t find that site. Check the address.') : userError('Couldn’t reach that site. Check this computer’s internet connection.', { offline: true })));
  });
}
// Sends JSON to a server you added yourself (your own AI server). Never used for anything else.
export function post(url, data, { timeout = 120000, max = 2e6 } = {}) {
  let u;
  try { u = new URL(url); } catch { return Promise.reject(userError('That isn’t a web address.')); }
  if (!trusted.has(u.origin)) return Promise.reject(userError('Zom’s Feed only sends to servers you added in Settings.'));
  const payload = Buffer.from(JSON.stringify(data));
  if (transport) return transport(u.href, { method: 'POST', body: data }).then(r => {
    if (!r || (r.status && r.status !== 200)) throw userError(`That server answered with error ${r?.status || 'nothing'}.`);
    return typeof r.body === 'string' || Buffer.isBuffer(r.body) ? JSON.parse(String(r.body)) : r.body;
  });
  return new Promise((resolve, reject) => {
    const req = (u.protocol === 'http:' ? http : https).request(u, { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/json', 'Content-Length': payload.length }, timeout }, res => {
      const parts = []; let size = 0;
      res.on('data', c => { size += c.length; if (size > max) res.destroy(); else parts.push(c); });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(userError(`That server answered with error ${res.statusCode}.`));
        try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch { reject(userError('That server didn’t answer the way Zom’s Feed expected.')); }
      });
      res.on('error', () => reject(userError('The answer broke off.')));
    });
    req.on('timeout', () => req.destroy(userError('That server took too long to answer.')));
    req.on('error', e => reject(e.user ? e : userError('Couldn’t reach that server. Check that it’s running.')));
    req.end(payload);
  });
}
export async function json(url) {
  const r = await get(url, { accept: 'application/json', max: 8e6 });
  if (!r) throw userError('That site sent back too much.');
  try { return JSON.parse(r.buf.toString('utf8')); } catch { throw userError('That site didn’t answer the way Zom’s Feed expected.'); }
}
export async function text(url) {
  const r = await get(url, { accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.5', max: 8e6 });
  if (!r) throw userError('That feed is too big.');
  return r.buf.toString('utf8');
}

// Pictures and videos. The file type is decided by looking at the bytes, not by what the site claims.
export function sniff(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', kind: 'image' };
  if (buf.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return { ext: 'png', kind: 'image' };
  if (buf.subarray(0, 3).toString() === 'GIF') return { ext: 'gif', kind: 'image' };
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return { ext: 'webp', kind: 'image' };
  if (buf.subarray(4, 8).toString() === 'ftyp') { const brand = buf.subarray(8, 12).toString(); return /avif|avis/.test(brand) ? { ext: 'avif', kind: 'image' } : { ext: 'mp4', kind: 'video' }; }
  if (buf.subarray(0, 4).equals(Buffer.from('1a45dfa3', 'hex'))) return { ext: 'webm', kind: 'video' };
  return null;
}
export async function media(url, { video = 40e6, image = 12e6, kind = '' } = {}) {
  // Some servers are slow, so videos get longer than pictures.
  const r = await get(url, { max: Math.max(video, image), accept: 'image/*, video/mp4, video/webm', deadline: Date.now() + (kind === 'video' ? 180e3 : 45e3) }).catch(() => null);
  if (!r) return null;
  const t = sniff(r.buf);
  if (!t || (t.kind === 'image' && r.buf.length > image)) return null;
  return { buf: r.buf, ...t };
}
