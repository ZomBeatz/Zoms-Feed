import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { look, same } from '../server/look.mjs';
import { crc32, zip } from '../server/zip.mjs';
import { plan } from '../server/autostart.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Draws a PNG from a function that says how bright each spot is.
function png(w, h, at) {
  const chunk = (type, d) => { const n = Buffer.alloc(4), t = Buffer.concat([Buffer.from(type), d]), c = Buffer.alloc(4); n.writeUInt32BE(d.length); c.writeUInt32BE(crc32(t)); return Buffer.concat([n, t, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 0;
  const rows = Buffer.alloc((w + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rows[y * (w + 1) + 1 + x] = at(x / w, y / h);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
const wave = (x, y) => Math.round(128 + 100 * Math.sin(x * 9) * Math.cos(y * 7));

test('a resized copy is recognized, a different caption isn’t', () => {
  const a = look(png(400, 300, wave), 'png'), small = look(png(200, 150, wave), 'png');
  const words = look(png(400, 300, (x, y) => y > 0.8 && x > 0.2 && x < 0.8 ? 255 : wave(x, y)), 'png');
  assert.deepEqual([a.w, a.h, a.print.length], [400, 300, 256]);
  assert.equal(same(a, small), true); assert.equal(same(a, words), false);
  assert.equal(look(png(100, 100, () => 200), 'png').print, '', 'a plain picture has no print, since they all look alike');
});

test('damaged or odd files never crash it', () => {
  const good = png(64, 64, wave);
  for (const ext of ['jpg', 'png', 'gif', 'webp', 'mp4', 'svg']) for (const b of [Buffer.alloc(0), Buffer.from('ffd8ffe0', 'hex'), good.subarray(0, 60), Buffer.concat([good.subarray(0, 40), Buffer.alloc(50, 255)])]) assert.equal(typeof look(b, ext).w, 'number');
});

test('saved memes zip up, and other tools can open them', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zf-zip-')); fs.writeFileSync(path.join(dir, 'a'), 'hello'); fs.writeFileSync(path.join(dir, 'b'), Buffer.alloc(1000, 7));
  const parts = []; for await (const p of zip([{ path: path.join(dir, 'a'), name: 'Café.txt', at: 1e12 }, { path: path.join(dir, 'gone'), name: 'x' }, { path: path.join(dir, 'b'), name: 'b.bin', at: 0 }])) parts.push(p);
  const z = Buffer.concat(parts), end = z.length - 22;
  assert.equal(z.readUInt32LE(end), 0x06054b50); assert.equal(z.readUInt16LE(end + 10), 2, 'a missing file is left out');
  const dirAt = z.readUInt32LE(end + 16); assert.equal(z.readUInt32LE(dirAt), 0x02014b50); assert.equal(z.readUInt32LE(dirAt + 16), crc32(Buffer.from('hello'))); assert.equal(dirAt + z.readUInt32LE(end + 12), end);
  fs.writeFileSync(path.join(dir, 'z.zip'), z); if (process.env.KEEP_ZIP) fs.copyFileSync(path.join(dir, 'z.zip'), process.env.KEEP_ZIP);
});

test('starting at login is written the right way for each system', () => {
  const opt = { node: '/usr/bin/node', app: '/home/z/My Apps/100%/index.mjs', root: '/home/z' };
  assert.match(plan('linux', '/home/z', ['--lan'], opt).text, /ExecStart="\/usr\/bin\/node" "\/home\/z\/My Apps\/100%%\/index\.mjs" "--lan"/);
  assert.match(plan('darwin', '/Users/z', ['--data', 'a&b'], opt).text, /<string>a&#38;b<\/string>/);
  assert.match(plan('win32', 'C:\\Users\\z', [], opt).text, /Run """\/usr\/bin\/node"" ""\/home/);
  assert.equal(plan('plan9', '/', []), null);
});
