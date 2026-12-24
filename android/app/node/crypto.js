// SHA-1, to tell files and posts apart (not for secrets), and random bytes for links.
import { Buffer } from './buffer.js';

export function sha1(data) {
  const n = data.length, rest = n % 64, end = new Uint8Array(rest < 56 ? 64 : 128), W = new Int32Array(80);
  end.set(data.subarray(n - rest)); end[rest] = 0x80;
  const v = new DataView(end.buffer); v.setUint32(end.length - 8, Math.floor(n / 0x20000000)); v.setUint32(end.length - 4, (n << 3) >>> 0);
  let A = 0x67452301, B = 0xefcdab89 | 0, C = 0x98badcfe | 0, D = 0x10325476, E = 0xc3d2e1f0 | 0;
  const block = (b, p) => {
    for (let i = 0; i < 16; i++, p += 4) W[i] = b[p] << 24 | b[p + 1] << 16 | b[p + 2] << 8 | b[p + 3];
    for (let i = 16; i < 80; i++) { const x = W[i - 3] ^ W[i - 8] ^ W[i - 14] ^ W[i - 16]; W[i] = x << 1 | x >>> 31; }
    let a = A, c = C, d = D, e = E, y = B;
    for (let i = 0; i < 80; i++) {
      const f = i < 20 ? (y & c | ~y & d) + 0x5a827999 : i < 40 ? (y ^ c ^ d) + 0x6ed9eba1 : i < 60 ? (y & c | y & d | c & d) + 0x8f1bbcdc : (y ^ c ^ d) + 0xca62c1d6;
      const t = (a << 5 | a >>> 27) + f + e + W[i] | 0; e = d; d = c; c = y << 30 | y >>> 2; y = a; a = t;
    }
    A = A + a | 0; B = B + y | 0; C = C + c | 0; D = D + d | 0; E = E + e | 0;
  };
  for (let p = 0; p < n - rest; p += 64) block(data, p);
  for (let p = 0; p < end.length; p += 64) block(end, p);
  const out = new Buffer(20), o = new DataView(out.buffer); [A, B, C, D, E].forEach((x, i) => o.setInt32(i * 4, x)); return out;
}
const createHash = () => { const parts = [], h = { update(x) { parts.push(typeof x === 'string' ? Buffer.from(x) : x); return h; }, digest(how) { const d = sha1(parts.length === 1 ? parts[0] : Buffer.concat(parts)); return how ? d.toString(how) : d; } }; return h; };
const randomBytes = n => globalThis.crypto.getRandomValues(new Buffer(n));
export default { createHash, randomBytes };
