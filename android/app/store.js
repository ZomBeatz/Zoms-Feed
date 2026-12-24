// Where the phone keeps its data: one file for your setup, and a folder of pictures, both in the app's
// own private storage. The app does the writing (Disk.java). Same shape as server/store.mjs.
import { blank } from './core/store.mjs';
import crypto from './node/crypto.js';

// Asks the app for something small and waits for the answer. Only a worker may do this.
function now(path) { const x = new XMLHttpRequest(); x.open('GET', path, false); x.send(); return x; }

export async function openStore({ send, idOf, trouble }) {
  const r = await fetch('/data'), text = r.ok ? await r.text() : '';
  let data = blank(), timer = null, dirty = false;
  if (text) try { data = { ...data, ...JSON.parse(text) }; } catch { send('bad'); trouble('Your setup couldn’t be read, so Zom’s Feed started fresh. The old file is still on the phone.'); }
  const ids = new Map();
  const store = {
    dir: '', data, images: '', id: () => String(++data.seq), token: () => crypto.randomBytes(18).toString('base64url'),
    saveNow() { clearTimeout(timer); timer = null; dirty = false; send('save', JSON.stringify(data)); },
    save() { dirty = true; timer ||= setTimeout(store.saveNow, 700); },
    flush() { if (dirty) store.saveNow(); },
    saved(how) { if (how === 'full') { trouble('This phone is out of space, so the last changes aren’t saved yet.'); clearTimeout(timer); dirty = true; timer = setTimeout(store.saveNow, 60e3); } },
    known(hash, id) { ids.set(hash, id); },
    // The file is on the phone already, under a temporary name. This gives it its real one.
    writeImage(name, buf) {
      const id = idOf(buf) || ids.get(name.split('.')[0]), x = now('/keep?' + new URLSearchParams({ id: id || '', name }));
      if (x.status !== 200) throw Object.assign(new Error('Couldn’t keep that file.'), { code: x.status === 507 ? 'ENOSPC' : 'EIO' });
      return buf.length;
    },
    removeImage(name) { send('drop', name); },
    readImage() { throw new Error('Not on the phone'); }, imagePath: name => name,
    async sweep() { const used = new Set(data.posts.flatMap(x => x.imgs.map(i => i.file))); for (const f of await (await fetch('/files')).json()) if (!used.has(f)) store.removeImage(f); },
  };
  return store;
}
