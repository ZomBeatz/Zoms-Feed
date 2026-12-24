// The Android app runs the same feed rules as the computer version. These check the parts that stand in
// for Node on the phone against the real thing, and that everything the app needs is really there.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { Buffer as Small } from '../android/app/node/buffer.js';
import smallCrypto from '../android/app/node/crypto.js';
import { inflateSync } from '../android/app/node/zlib.js';
import { BlockList, isIP } from '../android/app/node/net.js';
import { assemble } from '../android/build.mjs';

const root = path.join(import.meta.dirname, '..');
const plain = b => Buffer.from(b);

test('phone: buffers read and write like Node’s', () => {
  const b = crypto.randomBytes(500), s = Small.from(b);
  assert.ok(Small.isBuffer(s) && Small.isBuffer(s.subarray(3, 9)) && Small.isBuffer(Small.concat([s, s])));
  for (const how of ['hex', 'base64', 'base64url', 'latin1']) assert.equal(s.toString(how), b.toString(how), how);
  for (const how of ['hex', 'base64', 'base64url']) assert.deepEqual(plain(Small.from(b.toString(how), how)), b, how);
  const words = 'Zom’s Feed 😂 über'; assert.equal(Small.from(words).toString(), words); assert.deepEqual(plain(Small.from(words)), Buffer.from(words));
  for (const f of ['readUInt16LE', 'readUInt16BE', 'readUInt32LE', 'readUInt32BE']) assert.equal(s[f](7), b[f](7), f);
  assert.equal(s.readUIntLE(5, 3), b.readUIntLE(5, 3));
  assert.throws(() => s.readUInt32BE(498), RangeError);
  assert.ok(s.equals(Small.from(b)) && !s.equals(s.subarray(1)));
  assert.equal(Small.concat([s.subarray(0, 10), s.subarray(10)]).equals(s), true);
});

test('phone: file fingerprints match Node’s at every length', () => {
  for (const n of [0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000, 70001]) {
    const b = crypto.randomBytes(n), want = crypto.createHash('sha1').update(b).digest('hex');
    assert.equal(smallCrypto.createHash('sha1').update(Small.from(b)).digest('hex'), want, `${n} bytes`);
  }
  assert.equal(smallCrypto.createHash('sha1').update('mème').digest('base64url'), crypto.createHash('sha1').update('mème').digest('base64url'));
  assert.equal(smallCrypto.randomBytes(12).toString('hex').length, 24);
});

test('phone: unpacks picture data like Node', () => {
  const noise = crypto.randomBytes(90000), text = Buffer.from('a picture of a cat, '.repeat(9000)), ramp = Buffer.from(Array.from({ length: 200000 }, (_, i) => (i * i >> 7) & 255));
  for (const [name, b] of Object.entries({ noise, text, ramp, empty: Buffer.alloc(0), one: Buffer.from('x') }))
    for (const opts of [{ level: 0 }, { level: 1 }, { level: 9 }, { strategy: zlib.constants.Z_FIXED }, { strategy: zlib.constants.Z_HUFFMAN_ONLY }, { strategy: zlib.constants.Z_RLE }])
      assert.ok(plain(inflateSync(Small.from(zlib.deflateSync(b, opts)))).equals(b), `${name} ${JSON.stringify(opts)}`);
  const packed = zlib.deflateSync(ramp);
  assert.throws(() => inflateSync(Small.from(packed), { maxOutputLength: 1000 }));       // a picture that claims to be huge
  assert.throws(() => inflateSync(Small.from(packed.subarray(0, 900))));                 // one that broke off
  assert.throws(() => inflateSync(Small.from('not a picture')));
});

test('phone: tells private addresses apart like Node', () => {
  const ips = ['1.2.3.4', '10.0.0.1', '256.1.1.1', '01.2.3.4', '::1', '::', 'fe80::1', '2606:4700::1111', '::ffff:10.0.0.1', '64:ff9b::a00:1', '1::2::3', 'example.com', '12345::', ''];
  for (const ip of ips) assert.equal(isIP(ip), net.isIP(ip), ip);
  const a = new BlockList(), b = new net.BlockList(); for (const l of [a, b]) { l.addSubnet('10.0.0.0', 8, 'ipv4'); l.addSubnet('172.16.0.0', 12, 'ipv4'); l.addSubnet('fc00::', 7, 'ipv6'); l.addSubnet('2001:db8::', 32, 'ipv6'); }
  for (const [ip, k] of [['10.255.0.1', 'ipv4'], ['11.0.0.1', 'ipv4'], ['172.31.255.255', 'ipv4'], ['172.32.0.0', 'ipv4'], ['fd12::1', 'ipv6'], ['2001:db8:1::', 'ipv6'], ['2001:db9::', 'ipv6']]) assert.equal(a.check(ip, k), b.check(ip, k), ip);
});

test('phone: the app itself refuses the same addresses as the computer version', () => {
  const list = (file, rx) => fs.readFileSync(path.join(root, file), 'utf8').match(rx)[1];
  const here = [...fs.readFileSync(path.join(root, 'server/net.mjs'), 'utf8').matchAll(/\['([\da-f.:]+)', (\d+)\]/g)].map(m => `${m[1]}/${m[2]}`);
  const there = [...list('android/src/com/zombeatz/zomsfeed/Net.java', /CLOSED = \{([\s\S]*?)\};/).matchAll(/"([^"]+)"/g)].map(m => m[1]);
  assert.ok(here.length > 20); assert.deepEqual(there, here);
});

test('phone: everything the app needs is in it, and nothing from Node', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zf-phone-'));
  try {
    assemble(dir);
    const files = fs.readdirSync(dir, { recursive: true }).filter(f => /\.(m?js|html)$/.test(f)), has = p => fs.existsSync(path.join(dir, p));
    for (const f of files) {
      const s = fs.readFileSync(path.join(dir, f), 'utf8');
      assert.doesNotMatch(s, /from 'node:/, f);
      for (const [, to] of s.matchAll(/^(?:import|export)\b[^;]*?from '([^']+)'/gm)) assert.ok(has(to.startsWith('/') ? to : path.join(path.dirname(f), to)), `${f} needs ${to}`);
      for (const [, to] of s.matchAll(/(?:src|href)="(\/[^"#$]+\.\w+)"/g)) assert.ok(has(to), `${f} needs ${to}`);
    }
    // Every word on the phone is about the phone. (Only blank() is used from store.mjs.)
    for (const f of files.filter(f => !/^node|store.mjs/.test(f))) for (const l of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) if (!/^\s*(\/\/|\/?\*)/.test(l)) assert.doesNotMatch(l.replace(/\/\/ .*$/, ''), /['`>][^'`]*\b(this|your) computer/i, `${f}: ${l.slice(0, 200)}`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
