// Where Zom's Feed keeps its data: one JSON file for everything you set up, plus a folder of pictures.
// Writes go to a temporary file first and are then renamed, so a crash never leaves a half-written file.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const blank = () => ({
  version: 1,
  seq: 0,
  settings: { ads: true, words: '', hours: 6, cap: 2000, adsSkipped: 0 },
  people: [],
  creators: [],
  posts: [],
  asks: [],
  seen: [],          // picture ids already in the feed, so reposts of the same picture are skipped
  lastPull: 0,
  managerKey: crypto.randomBytes(18).toString('base64url'),
});

export function openStore(dir) {
  fs.mkdirSync(path.join(dir, 'images'), { recursive: true });
  const file = path.join(dir, 'zoms-feed.json');
  let data;
  try { data = { ...blank(), ...JSON.parse(fs.readFileSync(file, 'utf8')) }; }
  catch (e) {
    if (e.code !== 'ENOENT') {
      // Keep the unreadable file for a person to look at, and start fresh beside it.
      const bad = file + '.unreadable-' + Date.now();
      fs.renameSync(file, bad);
      console.error(`Couldn't read ${file}. It was moved to ${bad} and Zom's Feed started with nothing.`);
    }
    data = blank();
  }
  let timer = null;
  const store = {
    dir, data,
    images: path.join(dir, 'images'),
    id: () => String(++data.seq),
    token: () => crypto.randomBytes(18).toString('base64url'),
    saveNow() {
      clearTimeout(timer); timer = null;
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(data));
      fs.renameSync(tmp, file);
    },
    save() { if (!timer) timer = setTimeout(() => store.saveNow(), 150); },
    writeImage(name, buf) { fs.writeFileSync(path.join(store.images, name), buf); return buf.length; },
    removeImage(name) { fs.rmSync(path.join(store.images, path.basename(name)), { force: true }); },
    readImage(name) { return fs.readFileSync(path.join(store.images, path.basename(name))); },
    imagePath(name) { return path.join(store.images, path.basename(name)); },
  };
  store.saveNow();
  return store;
}
