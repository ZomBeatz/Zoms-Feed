// A folder on this computer, and the folders inside it. Drop memes in and they show up in the feed.
import fs from 'node:fs';
import path from 'node:path';
import { picture, post, userError, video } from './common.mjs';

const SHOW = /\.(jpe?g|png|gif|webp|avif|mp4|webm)$/i, MOVIE = /\.(mp4|webm)$/i;
function* walk(dir, deep = 0) {
  let all; try { all = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { if (!deep) throw userError('Can’t open that folder. Check the path, and that it’s a folder.'); return; }
  for (const f of all) {
    if (f.name.startsWith('.')) continue;
    if (f.isDirectory() && deep < 4) yield* walk(path.join(dir, f.name), deep + 1); else if (f.isFile() && SHOW.test(f.name)) yield path.join(dir, f.name);
  }
}
export default [{
  type: 'folder', label: 'Folder on this computer', ageless: true, help: ['~/Pictures/Memes', 'A folder on this computer, and the folders inside it'],
  match: s => s.startsWith('/') || s.startsWith('~/') || /^[A-Za-z]:\\/.test(s) ? s.replace(/^~(?=\/)/, process.env.HOME || '~') : null,
  async profile(ref) {
    const dir = path.resolve(ref);
    if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw userError('Can’t find that folder.');
    return { ref: dir, name: path.basename(dir) || dir, handle: dir, url: '' };
  },
  async posts(dir) {
    const out = [];
    for (const p of walk(dir)) {
      if (out.length >= 5000) break;
      const st = fs.statSync(p, { throwIfNoEntry: false }); if (!st || st.size > 200e6) continue;
      const alt = path.basename(p).replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
      out.push(post({ id: p + st.size, at: st.mtimeMs, media: [(MOVIE.test(p) ? video : picture)('file:' + p, { alt })] }));
    }
    return out.sort((a, b) => b.at - a.at);
  },
}];
