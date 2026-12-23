// Helpers every service shares. A service is a list of source types, each one looking like this:
//   type       a short name, saved with the source
//   label      what people see, like "Lemmy community"
//   match(s)   turns what was pasted into a `ref` for this type, or null if it isn't one of these
//   profile(ref)      looks it up before following: { name, handle, url, warn, and a better ref or type }
//   posts(ref, opt)   recent posts, each made with post(). opt: { sort, fresh(key) }
//   sorts      optional: { hot: 'Hot right now', ... }. Lists that aren't in time order are named in `ranked`
//   likes      true if posts come with a number of likes
//   ageless    true for collections where old posts are as good as new ones
//   find(q)    optional: sources matching a word, for the search box
//   help       optional: [what to paste, what it is], shown under "What can I paste?"
import crypto from 'node:crypto';
import { userError } from '../net.mjs';

export { userError };
export const ADULT = new Set(['porn', 'sexual', 'nudity', 'graphic-media', 'gore', 'sexual-figurative', 'nsfw']);
export const IMG = /\.(jpe?g|png|gif|webp|avif)(\?|$)/i, VID = /\.(mp4|webm|gifv)(\?|$)/i;
export const hash = s => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 16);
export const ts = s => Date.parse(s) || 0;
export const enc = encodeURIComponent;
// Names on some servers hold codes for tiny pictures, like :blobcat:.
export const noCodes = s => String(s ?? '').replace(/:[a-z0-9_]{2,40}:/gi, '').replace(/\s+/g, ' ').trim();
export const cut = (s, n) => String(s ?? '').slice(0, n);

export function host(h) {
  const s = String(h || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*$/.test(s)) throw userError('That doesn’t look like a website name.');
  return s;
}
export function name(s) {
  if (!/^[\p{L}\p{N}_.-]{1,80}$/u.test(s)) throw userError('That name has characters Zom’s Feed can’t use.');
  return s;
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '\u2014', ndash: '\u2013', lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„', laquo: '«', raquo: '»', bull: '•', middot: '·', deg: '°', copy: '©', reg: '®', trade: '™', euro: '€', pound: '£', yen: '¥', cent: '¢', sect: '§', times: '×', divide: '÷', plusmn: '±', frac12: '½', frac14: '¼', frac34: '¾', iexcl: '¡', iquest: '¿', szlig: 'ß', aelig: 'æ', AElig: 'Æ', oslash: 'ø', Oslash: 'Ø', aring: 'å', Aring: 'Å', ccedil: 'ç', Ccedil: 'Ç', ntilde: 'ñ', Ntilde: 'Ñ', hearts: '♥', larr: '←', rarr: '→', zwj: '\u200d', zwnj: '', shy: '', ensp: ' ', emsp: ' ', thinsp: ' ' };
const MARKS = { grave: '\u0300', acute: '\u0301', circ: '\u0302', tilde: '\u0303', uml: '\u0308' };
export const entity = s => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|([a-z]\w{1,8}));/gi, (m, hex, dec, word) => {
  if (word) {
    const k = word in NAMED ? word : word.toLowerCase(); if (k in NAMED) return NAMED[k];
    const a = word.match(/^([a-z])(grave|acute|circ|tilde|uml)$/i); return a ? (a[1] + MARKS[a[2].toLowerCase()]).normalize() : m;
  }
  const n = hex ? parseInt(hex, 16) : +dec; return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
});
export const plain = html => entity(String(html || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/(p|div|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 2000);

const ADS = /(#ad\b|#ads\b|#sponsored|\bsponsored\b|\bpromo code\b|\bdiscount code\b|\buse (my )?code\b|\baffiliate\b|\blink in bio\b|\d+% off\b|\bshop now\b)/i;
export const isAd = (...t) => ADS.test(t.join(' '));

export const picture = (url, more = {}) => ({ url, kind: 'image', w: 0, h: 0, alt: '', ...more });
export const video = (url, more = {}) => ({ url, kind: 'video', w: 0, h: 0, alt: '', ...more });
// Every service hands its posts over in this one shape.
export function post({ id, at = 0, text = '', media = [], nsfw = false, labels = [], link = '', score = 0, author = '', skip = false }) {
  text = cut(text, 2000).replace(/\s*\n\s*/g, '\n').trim();
  return {
    key: hash(id), at: Math.min(at || 0, Date.now()), text, media: media.filter(m => m?.url && m.kind).slice(0, 8), nsfw: !!nsfw, labels, score: +score || 0, author: cut(noCodes(author), 80),
    link: /^https:\/\//.test(link) ? link : '', ad: isAd(text, ...media.map(m => m?.alt || '')), skip,
  };
}
