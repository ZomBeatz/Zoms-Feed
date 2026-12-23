// Where Zom's Feed keeps its data: one JSON file for everything you set up, plus a folder of pictures.
// Writes go to a temporary file first and are then renamed, so a crash never leaves a half-written file.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const blank = () => ({
  version: 2, seq: 0, settings: {}, people: [], creators: [], posts: [], asks: [],
  seenKeys: [], seenFiles: [], prints: [],   // what's already been in the feed, so repeats can be skipped
  lastPull: 0, pin: null,
  managerKey: crypto.randomBytes(18).toString('base64url'),
});

export function openStore(dir) {
  // Only you can read the data folder: it holds everyone's feed links.
  fs.mkdirSync(path.join(dir, 'images'), { recursive: true, mode: 0o700 });
  try { fs.chmodSync(path.join(dir, 'images'), 0o700); } catch {} // folders from older versions were readable by everyone on this computer
  const file = path.join(dir, 'zoms-feed.json');
  let data;
  try { data = { ...blank(), ...JSON.parse(fs.readFileSync(file, 'utf8')) }; }
  catch (e) {
    if (e.code !== 'ENOENT') {
      if (!(e instanceof SyntaxError)) throw e; // no permission, for example: leave the file alone and say so
      // Keep the unreadable file for a person to look at, and start fresh beside it.
      const bad = file + '.unreadable-' + Date.now();
      fs.renameSync(file, bad);
      console.error(`Couldn't read ${file}. It was moved to ${bad} and Zom's Feed started with nothing.`);
    }
    data = blank();
  }
  let timer = null;
  const images = path.join(dir, 'images');
  const store = {
    dir, data, images,
    id: () => String(++data.seq),
    token: () => crypto.randomBytes(18).toString('base64url'),
    saveNow() {
      clearTimeout(timer); timer = null;
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
      fs.renameSync(tmp, file);
    },
    save() {
      timer ||= setTimeout(() => {
        try { store.saveNow(); } catch (e) { console.error(`Couldn't save (${e.code === 'ENOSPC' ? 'this computer is out of space' : e.message}). Trying again in a minute.`); timer = setTimeout(() => { timer = null; store.save(); }, 60e3); timer.unref(); }
      }, 150);
    },
    writeImage(name, buf) { const p = path.join(images, name); if (!fs.existsSync(p)) { fs.writeFileSync(p + '.part', buf); fs.renameSync(p + '.part', p); } return buf.length; },
    removeImage(name) { fs.rmSync(path.join(images, path.basename(name)), { force: true }); },
    readImage(name) { return fs.readFileSync(path.join(images, path.basename(name))); },
    imagePath(name) { return path.join(images, path.basename(name)); },
    // Clears pictures nothing uses anymore, left over from a crash.
    sweep() {
      const used = new Set(data.posts.flatMap(x => x.imgs.map(i => i.file)));
      for (const f of fs.readdirSync(images, { withFileTypes: true })) if (f.isFile() && !used.has(f.name)) fs.rmSync(path.join(images, f.name), { force: true });
    },
  };
  store.saveNow();
  return store;
}
