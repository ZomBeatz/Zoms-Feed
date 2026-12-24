// The only way Zom's Feed goes online. Every request:
// - is a plain GET over https, with no cookies, no passwords and no tokens, so it can't act as you;
// - refuses addresses on your own network (your router, this computer, other devices), checked on
//   every connection and every redirect, so a feed link can't be used to poke around your Wi-Fi;
// - has a time limit and a size limit.
// The one exception is servers you add yourself in Settings (a feed bridge like RSSHub, or your own
// AI server). Those exact addresses may be on your own network and may use plain http.
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream';

export const VERSION = '0.6.0';
const UA = `zoms-feed/${VERSION} (personal read-only meme reader)`;

const closed = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]]) closed.addSubnet(a, n, 'ipv4');
// The last few carry an IPv4 address inside them, so they could be used to sneak a private one past.
for (const [a, n] of [['::', 96], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8], ['100::', 64], ['2001:db8::', 32], ['64:ff9b::', 96], ['2002::', 16], ['2001::', 32]]) closed.addSubnet(a, n, 'ipv6');
export function isPublicIP(ip) {
  if (net.isIPv4(ip)) return !closed.check(ip, 'ipv4');
  if (!net.isIPv6(ip)) return false;
  const v4 = ip.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) return isPublicIP(v4[1]);
  return !/^::ffff:/i.test(ip) && !closed.check(ip, 'ipv6');
}
// DNS answers are checked at the moment of connecting, so a name can't switch to a private address later.
function lookup(host, opts, cb) {
  dns.lookup(host, { ...opts, all: true }, (err, list) => {
    if (err) return cb(err);
    const ok = list.filter(a => isPublicIP(a.address));
    if (!ok.length) return cb(Object.assign(new Error(PRIVATE), { code: 'EPRIVATE' }));
    opts.all ? cb(null, ok) : cb(null, ok[0].address, ok[0].family);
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

// Tests swap this out so the whole app can be checked without going online. The phone app swaps it for
// its own downloader, which follows the same rules (android/src). `why` is one of the troubles below.
let transport = null;
export function setTransport(fn) { transport = fn; }
async function pretend(u, opts) {
  const r = await transport(u.href, opts);
  if (!r) throw trouble('lost');
  if (r.why) throw trouble(r.why);
  if (r.status && r.status !== 200) throw userError(answer(r.status), { status: r.status, retryAfter: r.retryAfter || 0 });
  if (r.big) return null;
  const buf = Buffer.isBuffer(r.body) ? r.body : Buffer.from(typeof r.body === 'string' ? r.body : JSON.stringify(r.body));
  return buf.length > opts.max ? null : { buf, type: r.type || '', charset: r.charset || '', url: r.url || u.href };
}

const SLOW = 'That site took too long to answer.', PRIVATE = 'That address is on a private network, so Zom’s Feed won’t open it.';
const TROUBLES = {
  slow: [SLOW], private: [PRIVATE], loop: ['That site sent Zom’s Feed around in circles.'], where: ['That site sent Zom’s Feed to an address that doesn’t work.'], plain: ['Only https addresses are allowed.'],
  lost: ['Couldn’t find that site. Check the address.', true], broke: ['The download broke off. Zom’s Feed will try again.', true], down: ['Couldn’t reach that site. It may be down.', true],
  cert: ['That site’s security certificate isn’t valid, so Zom’s Feed won’t open it.'],
};
const trouble = k => { const [msg, net] = TROUBLES[k] || TROUBLES.down; return userError(msg, net ? { net } : {}); };
const answer = code => code === 404 || code === 410 ? 'Nothing found at that address.'
  : code === 401 || code === 403 || code === 422 ? 'That site only shows this to people who are signed in.'
  : code === 429 ? 'That site is getting too many requests. Zom’s Feed will try again later.'
  : code >= 500 ? `That site is having trouble right now (error ${code}).` : `That site answered with error ${code}.`;

export function get(url, { max = 3e6, accept = '*/*', hops = 4, timeout = 20000, deadline = Date.now() + 60000 } = {}) {
  return new Promise((done, fail) => {
    let stop;
    const resolve = v => { clearTimeout(stop); done(v); }, reject = e => { clearTimeout(stop); fail(e); };
    if (Date.now() > deadline) return reject(userError(SLOW));
    let u;
    try { u = new URL(url); } catch { return reject(userError('That isn’t a web address.')); }
    const mine = trusted.has(u.origin);
    if (u.protocol !== 'https:' && !(mine && u.protocol === 'http:')) return reject(trouble('plain'));
    if (u.username || u.password) return reject(userError('Addresses with a name or password in them aren’t allowed.'));
    const ip = u.hostname.replace(/^\[|\]$/g, '');
    if (!mine && net.isIP(ip) && !isPublicIP(ip)) return reject(trouble('private'));
    if (transport) return void pretend(u, { max, accept, deadline }).then(resolve, reject);
    const req = (u.protocol === 'http:' ? http : https).get(u, { ...(!mine && { lookup }), headers: { 'User-Agent': UA, Accept: accept, 'Accept-Encoding': 'gzip, deflate, br' }, timeout }, res => {
      const { statusCode: code, headers: h } = res;
      if (code >= 300 && code < 400 && h.location) {
        res.resume();
        if (hops <= 0) return reject(trouble('loop'));
        let next; try { next = new URL(h.location, u).href; } catch { return reject(trouble('where')); }
        return resolve(get(next, { max, accept, hops: hops - 1, timeout, deadline }));
      }
      if (code !== 200) { res.resume(); return reject(userError(answer(code), { status: code, retryAfter: +h['retry-after'] || 0 })); }
      if (+h['content-length'] > max) { res.destroy(); return resolve(null); }
      const enc = h['content-encoding'];
      const open = enc === 'gzip' ? [zlib.createGunzip()] : enc === 'deflate' ? [zlib.createInflate()] : enc === 'br' ? [zlib.createBrotliDecompress()] : [];
      const parts = []; let size = 0, big = false;
      pipeline(res, ...open, async function (from) {
        for await (const c of from) { size += c.length; if (size > max) { big = true; return; } parts.push(c); }
      }, e => {
        if (big) { res.destroy(); return resolve(null); }
        if (e) return reject(e.user ? e : trouble('broke'));
        resolve({ buf: Buffer.concat(parts), type: (h['content-type'] || '').split(';')[0].trim().toLowerCase(), charset: (String(h['content-type']).match(/charset=["']?([\w-]+)/i) || [])[1] || '', url: u.href });
      });
    });
    // No single request, slow trickle or not, may take longer than its deadline.
    stop = setTimeout(() => req.destroy(userError(SLOW)), Math.max(1, deadline - Date.now()));
    req.on('timeout', () => req.destroy(userError(SLOW)));
    req.on('error', e => reject(e.user ? e : e.code === 'EPRIVATE' ? userError(e.message) : e.code === 'ENOTFOUND' ? trouble('lost')
      : /CERT|SELF_SIGNED|TLS|SSL/.test(e.code || '') ? trouble('cert') : trouble('down')));
  });
}
// Sends JSON to a server you added yourself (your own AI server). Never used for anything else.
export function post(url, data, { timeout = 120e3, max = 2e6 } = {}) {
  return new Promise((resolve, reject) => {
    let u; try { u = new URL(url); } catch { return reject(userError('That isn’t a web address.')); }
    if (!trusted.has(u.origin)) return reject(userError('Zom’s Feed only sends to servers you added in Settings.'));
    const payload = Buffer.from(JSON.stringify(data));
    const req = (u.protocol === 'http:' ? http : https).request(u, { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/json', 'Content-Length': payload.length }, timeout }, res => {
      const parts = []; let size = 0;
      res.on('data', c => { size += c.length; if (size > max) res.destroy(); else parts.push(c); });
      res.on('error', () => {}); res.on('close', () => {
        if (res.statusCode !== 200) return reject(userError(`That server answered with error ${res.statusCode}.`));
        try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch { reject(userError('That server didn’t answer the way Zom’s Feed expected.')); }
      });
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
// Web pages and feeds. Older sites still use older alphabets, so the text is read the way the site says.
export async function page(url) {
  const r = await get(url, { accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, text/html;q=0.8, */*;q=0.5', max: 8e6 });
  if (!r) throw userError('That feed is too big.');
  const said = r.charset || (r.buf.subarray(0, 300).toString('latin1').match(/encoding=["']([\w-]+)["']/i) || [])[1] || 'utf-8';
  let text; try { text = new TextDecoder(said).decode(r.buf); } catch { text = r.buf.toString('utf8'); }
  return { text, url: r.url, type: r.type };
}
export const text = async url => (await page(url)).text;

// Pictures and videos. The file type is decided by looking at the bytes, not by what the site claims.
export function sniff(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', kind: 'image' };
  if (buf.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return { ext: 'png', kind: 'image' };
  if (buf.subarray(0, 3).toString() === 'GIF') return { ext: 'gif', kind: 'image' };
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return { ext: 'webp', kind: 'image' };
  if (buf.subarray(4, 8).toString() === 'ftyp') { const brand = buf.subarray(8, 12).toString(); return /avif|avis/.test(brand) ? { ext: 'avif', kind: 'image' } : /heic|heix|mif1/.test(brand) ? null : { ext: 'mp4', kind: 'video' }; }
  if (buf.subarray(0, 4).equals(Buffer.from('1a45dfa3', 'hex'))) return { ext: 'webm', kind: 'video' };
  return null;
}
// Downloads wait in line, so a big check never fills up this computer's memory or hammers a site.
function line(n) {
  let free = n; const waiting = [];
  return async fn => {
    if (free) free--; else await new Promise(r => waiting.push(r));
    try { return await fn(); } finally { const next = waiting.shift(); next ? next() : free++; }
  };
}
const pictures = line(8), videos = line(3);
// Answers with the file, `{ skip: true }` for one that will never work (too big, or not a picture or
// video), or null when it's worth trying again later.
export function media(url, { video = 40e6, image = 12e6, kind = '' } = {}) {
  return (kind === 'video' ? videos : pictures)(async () => {
    let r;
    // Some servers are slow, so videos get longer than pictures.
    try { r = await get(url, { max: kind === 'image' ? image : Math.max(video, image), accept: 'image/*, video/mp4, video/webm, */*;q=0.5', deadline: Date.now() + (kind === 'video' ? 180e3 : 45e3) }); }
    catch (e) { return e.status >= 400 && e.status < 500 && e.status !== 429 && e.status !== 408 ? { skip: true } : null; }
    if (!r) return { skip: true };
    const t = sniff(r.buf);
    if (!t || (t.kind === 'image' && r.buf.length > image)) return { skip: true };
    return { buf: r.buf, ...t };
  });
}
