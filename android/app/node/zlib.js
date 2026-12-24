// Unpacks the data inside PNG pictures, so repeats can be recognized. (RFC 1950 and 1951)
import { Buffer } from './buffer.js';

const LEN = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258], LX = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577], DX = DIST.map((_, i) => i < 4 ? 0 : (i >> 1) - 1);
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
// A table with an answer for every 15 bits that could come next: the symbol, and how many bits it took.
function table(lens) {
  const count = new Uint16Array(16), next = new Uint16Array(16), t = new Uint16Array(32768); for (const l of lens) count[l]++; count[0] = 0;
  for (let i = 1, c = 0; i < 16; i++) next[i] = c = c + count[i - 1] << 1;
  lens.forEach((l, s) => { if (!l) return; let c = next[l]++, r = 0; for (let i = 0; i < l; i++) { r = r << 1 | c & 1; c >>= 1; } for (let i = r; i < 32768; i += 1 << l) t[i] = s << 4 | l; });
  return t;
}
let fixed;
export function inflateSync(b, { maxOutputLength = 1e9 } = {}) {
  let p = 2, acc = 0, have = 0, at = 0, out = new Buffer(Math.min(maxOutputLength, Math.max(1024, b.length * 4)));
  const bad = () => { throw new Error('Broken picture data'); };
  if ((b[0] & 15) !== 8 || (b[0] << 8 | b[1]) % 31) bad();
  const bits = n => { while (have < n) { if (p >= b.length) bad(); acc |= b[p++] << have; have += 8; } const v = acc & (1 << n) - 1; acc >>>= n; have -= n; return v; };
  const code = t => { while (have < 15 && p < b.length) { acc |= b[p++] << have; have += 8; } const v = t[acc & 32767], n = v & 15; if (!n || n > have) bad(); acc >>>= n; have -= n; return v >> 4; };
  const room = n => { if (at + n > maxOutputLength) bad(); if (at + n > out.length) { const big = new Buffer(Math.min(maxOutputLength, Math.max(at + n, out.length * 2))); big.set(out); out = big; } };
  for (let last = 0; !last;) {
    last = bits(1); const kind = bits(2);
    if (kind === 0) {
      p -= have >> 3; acc = have = 0; const n = b[p] | b[p + 1] << 8; p += 4; if (p + n > b.length) bad();
      room(n); out.set(b.subarray(p, p + n), at); at += n; p += n; continue;
    }
    let L, D;
    if (kind === 1) [L, D] = fixed ||= [table(Array.from({ length: 288 }, (_, i) => i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)), table(new Array(30).fill(5))];
    else if (kind === 2) {
      const nl = bits(5) + 257, nd = bits(5) + 1, nc = bits(4) + 4, cl = new Array(19).fill(0); for (let i = 0; i < nc; i++) cl[ORDER[i]] = bits(3);
      const C = table(cl), lens = []; while (lens.length < nl + nd) { const s = code(C); if (s < 16) lens.push(s); else { const v = s === 16 ? lens.at(-1) ?? bad() : 0; for (let n = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7); n--;) lens.push(v); } }
      L = table(lens.slice(0, nl)); D = table(lens.slice(nl, nl + nd));
    } else bad();
    for (let s; (s = code(L)) !== 256;) {
      if (s < 256) { if (at >= out.length) room(1); out[at++] = s; continue; }
      if (s > 285) bad(); const n = LEN[s - 257] + bits(LX[s - 257]), d = code(D); if (d > 29) bad(); const back = DIST[d] + bits(DX[d]);
      if (back > at) bad(); room(n); for (let i = 0; i < n; i++, at++) out[at] = out[at - back];
    }
  }
  return out.subarray(0, at);
}
export default { inflateSync };
