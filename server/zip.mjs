// Packs saved memes into one zip file. Pictures and videos are compressed already, so they're stored as they are.
import fs from 'node:fs/promises';

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1; return n; });
export const crc32 = buf => { let c = 0xffffffff; for (const b of buf) c = TABLE[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const MOST = 0xf0000000; // plain zip files stop working a little under 4 GB

// Hands the zip over piece by piece, so a big one never has to fit in memory.
export async function* zip(files) {
  const index = []; let at = 0;
  for (const { path, name, at: when } of files) {
    const buf = await fs.readFile(path).catch(() => null); if (!buf || at + buf.length > MOST) continue;
    const n = Buffer.from(name), d = new Date(when || 0), h = Buffer.alloc(30), crc = crc32(buf);
    const time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, date = Math.max(0, d.getFullYear() - 1980) << 9 | d.getMonth() + 1 << 5 | d.getDate();
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); // names are UTF-8
    h.writeUInt16LE(time, 10); h.writeUInt16LE(date, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(buf.length, 18); h.writeUInt32LE(buf.length, 22); h.writeUInt16LE(n.length, 26);
    const e = Buffer.alloc(46); e.writeUInt32LE(0x02014b50, 0); e.writeUInt16LE(20, 4); h.copy(e, 6, 4, 30); e.writeUInt32LE(at, 42);
    index.push(e, n); at += 30 + n.length + buf.length;
    yield h; yield n; yield buf;
  }
  const size = index.reduce((s, b) => s + b.length, 0), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(index.length / 2, 8); end.writeUInt16LE(index.length / 2, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(at, 16);
  yield* index; yield end;
}
