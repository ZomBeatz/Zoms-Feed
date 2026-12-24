// The part of Node's Buffer that Zom's Feed uses, for the phone. Set as a global, like in Node.
const bytes = new TextEncoder(), words = new TextDecoder();
export class Buffer extends Uint8Array {
  static isBuffer(b) { return b instanceof Buffer; }
  static alloc(n) { return new Buffer(n); }
  static from(v, how = 'utf8') {
    if (typeof v !== 'string') return v instanceof ArrayBuffer ? new Buffer(v) : Buffer.concat([v]);
    if (how === 'hex') { const b = new Buffer(v.length >> 1); for (let i = 0; i < b.length; i++) b[i] = parseInt(v.substr(i * 2, 2), 16); return b; }
    if (how === 'base64' || how === 'base64url') { const s = atob(v.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, '')), b = new Buffer(s.length); for (let i = 0; i < b.length; i++) b[i] = s.charCodeAt(i); return b; }
    const u = bytes.encode(v); return new Buffer(u.buffer, u.byteOffset, u.length);
  }
  static concat(list) { const b = new Buffer(list.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of list) { b.set(x, at); at += x.length; } return b; }
  toString(how = 'utf8', from = 0, to = this.length) {
    const b = this.subarray(from, to);
    if (how === 'hex') { let s = ''; for (const x of b) s += (x < 16 ? '0' : '') + x.toString(16); return s; }
    if (how === 'latin1' || how.startsWith('base64')) {
      let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192));
      if (how === 'latin1') return s;
      s = btoa(s); return how === 'base64' ? s : s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    return words.decode(b);
  }
  equals(b) { return this.length === b.length && this.every((x, i) => x === b[i]); }
  readUIntLE(at, n) { let v = 0; for (let i = n - 1; i >= 0; i--) v = v * 256 + this.#one(at + i); return v; }
  readUIntBE(at, n) { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + this.#one(at + i); return v; }
  readUInt16LE(at) { return this.readUIntLE(at, 2); } readUInt32LE(at) { return this.readUIntLE(at, 4); }
  readUInt16BE(at) { return this.readUIntBE(at, 2); } readUInt32BE(at) { return this.readUIntBE(at, 4); }
  // Reading past the end is an error, as in Node. look.mjs counts on that for broken pictures.
  #one(i) { if (!(i >= 0 && i < this.length)) throw new RangeError('Past the end'); return this[i]; }
}
globalThis.Buffer ??= Buffer;
