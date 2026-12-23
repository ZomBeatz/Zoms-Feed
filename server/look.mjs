// Looks at a picture's bytes to learn its size, and makes a small "print" of it, so the same meme
// is recognized when another site has resized it or saved it again. No image library needed:
// JPEG files already hold a one-eighth size version of themselves, and PNG is zlib plus filters.
import zlib from 'node:zlib';

const N = 16;                         // a print is the average brightness of 16 x 16 spots
const none = { w: 0, h: 0, print: '' };

export function look(buf, ext) {
  try {
    if (ext === 'jpg') return jpeg(buf);
    if (ext === 'png') return png(buf);
    if (ext === 'gif') return { ...none, w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) };
    if (ext === 'webp') return webp(buf);
  } catch {}
  return none;
}

// Turns brightness values into a print: one letter for each spot, from dark to light. `w` and `h` can
// have fractions, since a JPEG's one-eighth size version rarely divides evenly.
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
export function printOf(gray, stride, w, h) {
  if (w < N || h < N) return '';
  const W = Math.min(stride, Math.ceil(w)), H = Math.ceil(h), rows = new Float64Array(N * H), out = new Float64Array(N * N);
  // Each pixel counts for exactly as much of a spot as it covers. First across, then down.
  const spread = (n, size, each) => { for (let c = 0; c < N; c++) { const a = c * size / N, z = (c + 1) * size / N; for (let x = Math.floor(a); x < Math.min(n, Math.ceil(z)); x++) each(c, x, (Math.min(z, x + 1) - Math.max(a, x)) / (z - a)); } };
  spread(W, w, (c, x, part) => { for (let y = 0; y < H; y++) rows[y * N + c] += gray[y * stride + x] * part; });
  spread(H, h, (r, y, part) => { for (let c = 0; c < N; c++) out[r * N + c] += rows[y * N + c] * part; });
  let lo = 255, hi = 0, s = '';
  for (const v of out) { const k = Math.max(0, Math.min(255, v)); lo = Math.min(lo, k); hi = Math.max(hi, k); s += ABC[Math.min(63, Math.round(k / 4))]; }
  return hi - lo < 24 ? '' : s;        // too plain to tell apart from other plain pictures
}
const VAL = new Uint8Array(128); [...ABC].forEach((c, i) => { VAL[c.charCodeAt(0)] = i; });
// How many spots clearly differ. Saving a picture again barely moves any. New words on it move many.
export function differ(a, b, stop = 256) {
  let n = 0; for (let i = 0; i < a.length && n <= stop; i++) { const d = VAL[a.charCodeAt(i)] - VAL[b.charCodeAt(i)]; if (d > 2 || d < -2) n++; }
  return n;
}
// The same picture, saved again or resized. Kept strict, because the same meme template with a
// different joke on it is a different meme.
export const same = (a, b) => !!(a.print && b.print && a.w && b.w && Math.abs(a.w / a.h - b.w / b.h) < 0.02 * (a.w / a.h) && differ(a.print, b.print, 1) <= 1);

function webp(b) {
  const kind = b.subarray(12, 16).toString();
  if (kind === 'VP8X') return { ...none, w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
  if (kind === 'VP8L') { const n = b.readUInt32LE(21); return { ...none, w: 1 + (n & 0x3fff), h: 1 + (n >> 14 & 0x3fff) }; }
  return { ...none, w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
}

function png(b) {
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20), depth = b[24], color = b[25], laced = b[28];
  const plain = { ...none, w, h };
  if (laced || w * h > 16e6) return plain;
  const data = []; let pal = null, clear = null;
  for (let p = 8; p + 8 <= b.length;) {
    const n = b.readUInt32BE(p), t = b.toString('latin1', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + n);
    if (t === 'IDAT') data.push(d); else if (t === 'PLTE') pal = d; else if (t === 'tRNS') clear = d; else if (t === 'IEND') break;
    p += 12 + n;
  }
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color], bpp = Math.max(1, ch * depth >> 3), row = Math.ceil(w * ch * depth / 8);
  const raw = zlib.inflateSync(Buffer.concat(data), { maxOutputLength: (row + 1) * h + 1024 });
  if (raw.length < (row + 1) * h) return plain;
  const gray = new Uint8Array(w * h); let prev = new Uint8Array(row), line = new Uint8Array(row);
  const lum = (r, g, bl, a) => (r * 77 + g * 151 + bl * 28 >> 8) * a / 255 + 255 - a;
  for (let y = 0; y < h; y++) {
    const at = y * (row + 1), f = raw[at];
    for (let i = 0; i < row; i++) {
      const x = raw[at + 1 + i], left = i >= bpp ? line[i - bpp] : 0, up = prev[i], corner = i >= bpp ? prev[i - bpp] : 0;
      let add = 0;
      if (f === 1) add = left; else if (f === 2) add = up; else if (f === 3) add = left + up >> 1;
      else if (f === 4) { const p = left + up - corner, pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - corner); add = pa <= pb && pa <= pc ? left : pb <= pc ? up : corner; }
      line[i] = x + add;
    }
    for (let x = 0; x < w; x++) {
      let v;
      if (depth === 8 || depth === 16) {
        const s = depth >> 3, i = x * ch * s;
        if (color === 0) v = line[i];
        else if (color === 2) v = lum(line[i], line[i + s], line[i + 2 * s], 255);
        else if (color === 3) { const k = line[i]; v = lum(pal[k * 3], pal[k * 3 + 1], pal[k * 3 + 2], clear && k < clear.length ? clear[k] : 255); }
        else if (color === 4) v = lum(line[i], line[i], line[i], line[i + s]);
        else v = lum(line[i], line[i + s], line[i + 2 * s], line[i + 3 * s]);
      } else {
        const k = line[x * depth >> 3] >> (8 - depth - (x * depth & 7)) & (1 << depth) - 1;
        v = color === 3 ? lum(pal[k * 3], pal[k * 3 + 1], pal[k * 3 + 2], clear && k < clear.length ? clear[k] : 255) : k * 255 / ((1 << depth) - 1);
      }
      gray[y * w + x] = v;
    }
    [prev, line] = [line, prev];
  }
  return { w, h, print: printOf(gray, w, w, h) };
}

// Reads only the average brightness of each 8 x 8 block. That's all a print needs, and it's quick.
function jpeg(b) {
  const Q = [], DC = [], AC = []; let F = null, restart = 0, turned = false;
  const table = (d, p) => {
    const counts = d.subarray(p, p + 16), codes = new Int16Array(65536).fill(-1); let code = 0, k = p + 16;
    for (let len = 1; len <= 16; len++) { for (let i = 0; i < counts[len - 1]; i++) { const from = code << 16 - len, to = code + 1 << 16 - len; codes.fill(d[k++] | len << 8, from, to); code++; } code <<= 1; }
    return [codes, k];
  };
  for (let p = 2; p < b.length - 4;) {
    if (b[p] !== 0xff) { p++; continue; }
    const m = b[p + 1]; if (m === 0xff || m === 0 || m >= 0xd0 && m <= 0xd8) { p += m === 0xff ? 1 : 2; continue; }
    if (m === 0xd9) break;
    const n = b.readUInt16BE(p + 2), d = b.subarray(p + 4, p + 2 + n);
    if (m === 0xe1 && d.subarray(0, 4).toString() === 'Exif') turned = sideways(d.subarray(6));
    else if (m === 0xdb) for (let i = 0; i < d.length;) { const t = d[i++]; Q[t & 15] = t >> 4 ? d.readUInt16BE(i) : d[i]; i += t >> 4 ? 128 : 64; }
    else if (m === 0xc4) for (let i = 0; i < d.length;) { const t = d[i++]; const [codes, next] = table(d, i); (t >> 4 ? AC : DC)[t & 15] = codes; i = next; }
    else if (m === 0xdd) restart = d.readUInt16BE(0);
    else if (m === 0xc0 || m === 0xc1 || m === 0xc2) F = { late: m === 0xc2, h: d.readUInt16BE(1), w: d.readUInt16BE(3), parts: Array.from({ length: d[5] }, (_, i) => ({ id: d[6 + i * 3], hs: d[7 + i * 3] >> 4, vs: d[7 + i * 3] & 15, q: d[8 + i * 3] })) };
    else if (m === 0xda && F) {
      const size = turned ? { w: F.h, h: F.w, print: '' } : { w: F.w, h: F.h, print: '' };
      if (!F.w || !F.h || F.w * F.h > 60e6) return size;
      return { ...size, print: scan(b, p + 2 + n, d, F, Q, DC, AC, restart) };
    }
    p += 2 + n;
  }
  return F ? { ...none, w: F.w, h: F.h } : none;
}
// Phones save photos sideways with a note to turn them.
function sideways(d) {
  const le = d.toString('latin1', 0, 2) === 'II', u16 = o => le ? d.readUInt16LE(o) : d.readUInt16BE(o), u32 = o => le ? d.readUInt32LE(o) : d.readUInt32BE(o);
  try { const at = u32(4), n = u16(at); for (let i = 0; i < n; i++) if (u16(at + 2 + i * 12) === 0x112) return u16(at + 10 + i * 12) >= 5; } catch {}
  return false;
}
function scan(b, p, d, F, Q, DC, AC, restart) {
  const n = d[0], use = Array.from({ length: n }, (_, i) => { const c = F.parts.find(x => x.id === d[1 + i * 2]); return { c, dc: DC[d[2 + i * 2] >> 4], ac: AC[d[2 + i * 2] & 15], pred: 0 }; });
  const low = F.late ? d[3 + n * 2] & 15 : 0; if (F.late && d[1 + n * 2] !== 0) return '';
  const hm = Math.max(...F.parts.map(c => c.hs)), vm = Math.max(...F.parts.map(c => c.vs)), Y = F.parts[0];
  if (!use.some(u => u.c === Y)) return '';
  const mx = Math.ceil(F.w / (8 * hm)), my = Math.ceil(F.h / (8 * vm)), stride = mx * Y.hs;
  const W = Math.ceil(F.w * Y.hs / hm / 8), H = Math.ceil(F.h * Y.vs / vm / 8), out = new Float32Array(stride * my * Y.vs), q = Q[Y.q] || 1;
  let acc = 0, have = 0, done = false;
  const fill = () => { while (have <= 16) { let x = p < b.length ? b[p] : 0; if (x === 0xff) { if (b[p + 1] === 0) p += 2; else { x = 0; done = true; } } else p++; acc = (acc << 8 | x) & 0xffffff; have += 8; } };
  const code = t => { if (have < 16) fill(); const v = t[acc >> have - 16 & 0xffff]; if (v < 0) throw 0; have -= v >> 8; return v & 255; };
  const bits = k => { if (!k) return 0; if (have < k) fill(); have -= k; return acc >> have & (1 << k) - 1; };
  const alone = n === 1, blocks = alone ? W * H : mx * my; let left = restart;
  const block = (u, x, y) => {
    const s = code(u.dc), v = bits(s); u.pred += s && v < 1 << s - 1 ? v - (1 << s) + 1 : v;
    if (u.c === Y) out[y * stride + x] = (u.pred << low) * q / 8 + 128;
    if (!F.late) for (let k = 1; k < 64;) { const rs = code(u.ac), r = rs >> 4, z = rs & 15; if (!z) { if (r < 15) break; k += 16; continue; } k += r + 1; bits(z); }
  };
  for (let i = 0; i < blocks; i++) {
    if (restart && !left) {
      have = 0; acc = 0; done = false; use.forEach(u => { u.pred = 0; }); left = restart;
      while (p < b.length - 1 && !(b[p] === 0xff && b[p + 1] >= 0xd0 && b[p + 1] <= 0xd7)) p++; p += 2;
    }
    if (alone) block(use[0], i % W, Math.floor(i / W));
    else for (const u of use) for (let v = 0; v < u.c.vs; v++) for (let h = 0; h < u.c.hs; h++) block(u, (i % mx) * u.c.hs + h, Math.floor(i / mx) * u.c.vs + v);
    left--; if (done && p >= b.length) break;
  }
  return printOf(out, stride, F.w * Y.hs / hm / 8, F.h * Y.vs / vm / 8);
}
