// The demo: made-up people, made-up sources and pictures drawn right here. It never goes online,
// and its data lives in a temporary folder that's thrown away when you stop it.
import fs from 'node:fs';
import { sniff, userError } from './net.mjs';

const art = (bg, body, top, bottom) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"><rect width="600" height="600" fill="${bg}"/>${body}<g font-family="Impact,Arial Black,sans-serif" font-size="54" fill="#fff" stroke="#000" stroke-width="4" paint-order="stroke" text-anchor="middle"><text x="300" y="80">${top}</text><text x="300" y="560">${bottom}</text></g></svg>`;

const PICS = [
  ['He has a 40 dollar bed. He chose the box.', art('#bfe3f5', '<rect x="150" y="300" width="300" height="190" fill="#c58b4e"/><path d="M150 300l-40-60h300l40 60z" fill="#d9a066"/><circle cx="300" cy="290" r="80" fill="#f2a65a"/><path d="M235 240l15-55 35 40M365 240l-15-55-35 40" fill="#f2a65a"/><circle cx="272" cy="285" r="10"/><circle cx="328" cy="285" r="10"/><path d="M290 315q10 10 20 0" stroke="#000" stroke-width="5" fill="none"/>', 'NEW BED', 'SAME BOX')],
  ['Monday mood', art('#ffe08a', '<rect x="170" y="170" width="260" height="270" rx="60" fill="#e3a15a"/><rect x="195" y="200" width="210" height="215" rx="44" fill="#f6d49b"/><circle cx="260" cy="290" r="12"/><circle cx="340" cy="290" r="12"/><path d="M270 340q30 25 60 0" stroke="#000" stroke-width="7" fill="none"/>', 'ME AT 7 AM', 'STILL LOADING')],
  ['The dryer took another one', art('#c8f0d0', '<path d="M260 140h90v220q0 70-70 90l-60 20q-50 10-60-30t40-60l60-20z" fill="#7b61c9"/><path d="M260 140h90v40h-90z" fill="#fff"/>', 'ONE SOCK', 'LIVES HERE NOW')],
  ['Due tomorrow. Started today.', art('#ffd0c2', '<path d="M140 450 420 170l40 40-280 280-60 20z" fill="#f5c542"/><path d="M420 170l40 40 30-30-40-40z" fill="#f27da1"/><path d="M140 450l-20 60 60-20z" fill="#3a2a1e"/>', 'HOMEWORK', 'IN PROGRESS (SOON)')],
  ['Skating lessons, week one', art('#d6dcff', '<ellipse cx="300" cy="340" rx="110" ry="150" fill="#1d2433"/><ellipse cx="300" cy="370" rx="70" ry="110" fill="#fff"/><circle cx="270" cy="270" r="10"/><circle cx="330" cy="270" r="10"/><path d="M285 300h30l-15 20z" fill="#f5a623"/><path d="M230 490h50M320 490h50" stroke="#f5a623" stroke-width="18" stroke-linecap="round"/>', 'FIRST DAY ON ICE', 'NAILED IT')],
  ['Watered it once. Now it runs the house.', art('#e4f7c8', '<rect x="230" y="380" width="140" height="110" rx="14" fill="#c4653a"/><path d="M300 380c0-90-80-120-120-110 10 60 60 100 120 110zM300 380c0-110 90-150 140-130-10 70-70 120-140 130z" fill="#3f9b4b"/>', 'MY PLANT', 'IS THRIVING')],
  ['Who made this', art('#ffe3f1', '<circle cx="300" cy="320" r="140" fill="#f7c948"/><circle cx="250" cy="290" r="18"/><circle cx="350" cy="290" r="18"/><path d="M240 370q60 50 120 0" stroke="#000" stroke-width="10" fill="none" stroke-linecap="round"/>', 'PANCAKE', 'HAPPY TO SEE YOU')],
  ['Taking the scenic route', art('#cfe9ff', '<path d="M0 470q150-60 300 0t300 0v130H0z" fill="#7cc576"/><circle cx="300" cy="380" r="46" fill="#9d7b5b"/><path d="M262 360q-30-80 10-90 30 30 20 70zM338 360q30-80-10-90-30 30-20 70z" fill="#9d7b5b"/><circle cx="285" cy="375" r="6"/><circle cx="315" cy="375" r="6"/>', 'THE BUNNY', 'IS LATE AGAIN')],
  ['When the song drops', art('#1d2433', '<g><circle cx="300" cy="320" r="120" fill="#ec6a3f"><animate attributeName="r" values="100;140;100" dur="0.6s" repeatCount="indefinite"/></circle><circle cx="260" cy="300" r="14"/><circle cx="340" cy="300" r="14"/><path d="M250 360q50 40 100 0" stroke="#000" stroke-width="10" fill="none"/></g>', 'ME', 'WHEN THE BASS HITS')],
  ['Loading my motivation', art('#2b3040', '<rect x="120" y="280" width="360" height="50" rx="25" fill="#3a4152"/><rect x="128" y="288" width="40" height="34" rx="17" fill="#4fb0ec"><animate attributeName="width" values="20;340;20" dur="3s" repeatCount="indefinite"/></rect>', 'MOTIVATION.EXE', 'PLEASE WAIT')],
  ['This is fine, it says so right here', art('#ffe9b0', '<g><path d="M300 200q40 60 0 120q-40-60 0-120z" fill="#ec6a3f"><animateTransform attributeName="transform" type="scale" values="1 1;1 1.08;1 1" dur="0.5s" repeatCount="indefinite" additive="sum"/></path><rect x="240" y="330" width="120" height="120" rx="20" fill="#9d7b5b"/></g>', 'THE TOAST', 'IS FINE')],
];
// A tall comic, a post with several pictures, and a video, so everything the player does can be tried.
const panel = (y, bg, body, words) => `<g transform="translate(0 ${y})"><rect x="10" y="10" width="580" height="430" rx="14" fill="${bg}" stroke="#222" stroke-width="5"/>${body}<text x="300" y="412" font-family="Arial,sans-serif" font-weight="bold" font-size="25" text-anchor="middle" fill="#222">${words}</text></g>`;
const ghost = (x, y, mouth) => `<g transform="translate(${x} ${y})"><path d="M-70 110V0a70 70 0 0 1 140 0v110l-28-20-28 20-28-20-28 20z" fill="#fff" stroke="#222" stroke-width="5"/><circle cx="-24" cy="-4" r="9"/><circle cx="24" cy="-4" r="9"/>${mouth}</g>`;
const COMIC = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 1810" width="600" height="1810"><rect width="600" height="1810" fill="#fafafa"/>${
  panel(0, '#cfe9ff', ghost(300, 180, '<path d="M-14 28q14 12 28 0" stroke="#222" stroke-width="5" fill="none"/>'), 'I will haunt this house forever.')}${
  panel(450, '#ffe3f1', ghost(200, 180, '<circle cy="30" r="10"/>') + '<rect x="350" y="110" width="150" height="180" rx="8" fill="#fff" stroke="#222" stroke-width="5"/><text x="425" y="210" font-family="Arial" font-size="24" text-anchor="middle">RENT DUE</text>', 'What is this paper?')}${
  panel(900, '#ffe9b0', ghost(300, 180, '<path d="M-14 36q14-14 28 0" stroke="#222" stroke-width="5" fill="none"/>'), 'It is how much?')}${
  panel(1350, '#c8f0d0', ghost(420, 200, '<path d="M-14 28q14 12 28 0" stroke="#222" stroke-width="5" fill="none"/>') + '<path d="M60 340V200l100-70 100 70v140z" fill="#c58b4e" stroke="#222" stroke-width="5"/><rect x="135" y="260" width="50" height="80" fill="#7a4a21"/>', 'I will haunt this shed for a while.')}</svg>`;
const face = (bg, mouth, word) => art(bg, `<circle cx="300" cy="310" r="150" fill="#f7c948"/><circle cx="245" cy="280" r="18"/><circle cx="355" cy="280" r="18"/>${mouth}`, word, '');
const SET = [face('#cfe9ff', '<path d="M230 370q70 60 140 0" stroke="#000" stroke-width="11" fill="none"/>', 'MONDAY PLAN'), face('#ffe9b0', '<path d="M235 380h130" stroke="#000" stroke-width="11"/>', 'WEDNESDAY'), face('#ffd0c2', '<path d="M235 395q65-55 130 0" stroke="#000" stroke-width="11" fill="none"/>', 'FRIDAY, STILL MONDAY PLAN')];
const CLIP = fs.readFileSync(new URL('./demo/clip.mp4', import.meta.url));
const FILES = { comic: { buf: Buffer.from(COMIC), ext: 'svg', kind: 'image', w: 600, h: 1810 }, clip: { buf: CLIP, ext: 'mp4', kind: 'video', w: 480, h: 480 } };
PICS.forEach(([, svg], i) => { FILES[i] = { buf: Buffer.from(svg), ext: 'svg', kind: 'image', w: 600, h: 600 }; });
SET.forEach((svg, i) => { FILES['set' + i] = { buf: Buffer.from(svg), ext: 'svg', kind: 'image', w: 600, h: 600 }; });
const media = (id, alt) => ({ url: 'demo:' + id, kind: FILES[id].kind, w: FILES[id].w, h: FILES[id].h, alt, loop: id === 'clip' });
const EXTRA = [['How the plan went', ['set0', 'set1', 'set2']], ['A ghost story', ['comic']], ['Turn the sound on for this one', ['clip']]];

const KINDS = { bluesky: 'Bluesky account', 'bluesky-feed': 'Bluesky feed', lemmy: 'Lemmy community', mastodon: 'Fediverse account', 'mastodon-tag': 'Fediverse hashtag', tumblr: 'Tumblr blog', rss: 'Website feed', folder: 'Folder on this computer' };
const SOURCES = [
  { type: 'bluesky', ref: 'demo|pixelpals.example', name: 'Pixel Pals', handle: '@pixelpals.example', url: '' },
  { type: 'lemmy', ref: 'demo|c/wholesome@demo.example', name: 'Wholesome Memes', handle: 'c/wholesome@demo.example', url: '' },
  { type: 'mastodon-tag', ref: 'demo|#catsofdemo', name: '#catsofdemo', handle: '#catsofdemo@demo.example', url: '' },
  { type: 'tumblr', ref: 'demo|dailydoodle.tumblr.com', name: 'Daily Doodle', handle: 'dailydoodle.tumblr.com', url: '' },
];
const idea = (topic, where, input, name, kid = true) => ({ topic, where, input, name, note: 'Made-up, for the demo.', kid });

// A pretend internet: every check brings one or two new made-up posts from each source.
export function demoSource() {
  let n = 5;
  const make = (src, k) => {
    const extra = k % 5 === 4 && EXTRA[Math.floor(k / 5) % EXTRA.length], i = k % PICS.length, text = extra ? extra[0] : PICS[i][0];
    return { key: `demo-${src.ref}-${k}`, at: Date.now() + k % 9 - 9, text, media: extra ? extra[1].map(id => media(id, text)) : [media(i, text)], ad: false, nsfw: false, labels: [], link: '', score: 10 + (k * 7) % 90, author: '' };
  };
  return {
    KINDS, sniff, TOPICS: { memes: 'Memes', cats: 'Cats', dogs: 'Dogs', comics: 'Comics' },
    HELP: [['c/wholesome@demo.example', 'A made-up Lemmy community'], ['#dogsofdemo', 'A made-up hashtag'], ['sillyscience.tumblr.com', 'A made-up blog']],
    SUGGESTED: [idea('memes', 'Lemmy', 'c/officelife@demo.example', 'Office Life', false), idea('dogs', 'Fediverse', '#dogsofdemo', 'Dogs of Demo'), idea('cats', 'Bluesky', 'boxcats.example', 'Box Cats'), idea('comics', 'Tumblr', 'sillyscience.tumblr.com', 'Silly Science')],
    traits: c => ({ sorts: c.type === 'lemmy' ? { hot: 'Hot right now', top: 'Top today', new: 'Newest' } : null, likes: c.type !== 'tumblr', ageless: true, ranked: true }),
    async profile(input) {
      const s = String(input || '').trim();
      if (!s) throw userError('Paste a link, handle or name.');
      if (/reddit/i.test(s)) throw userError('Reddit only shows posts to apps that sign in, so Zom’s Feed can’t follow it. Lemmy has many of the same communities: search for the subject below.');
      const type = s.startsWith('#') ? 'mastodon-tag' : s.startsWith('c/') ? 'lemmy' : /tumblr/.test(s) ? 'tumblr' : /^https:/.test(s) ? 'rss' : 'bluesky';
      const base = s.replace(/^https?:\/\/(www\.)?/i, '').replace(/^[#@]|^c\//, '').split(/[@./]/)[0];
      return { type, ref: 'demo|' + s.toLowerCase(), name: type === 'mastodon-tag' ? '#' + base : base.replace(/^./, c => c.toUpperCase()).replace(/([a-z])([A-Z])/g, '$1 $2'), handle: s, url: '' };
    },
    async find(q) {
      const w = q.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '') || 'memes', W = w.replace(/^./, c => c.toUpperCase());
      return { found: [
        { input: `c/${w}@demo.example`, name: W, where: 'Lemmy', note: '12,400 made-up members' }, { input: `#${w}`, name: '#' + w, where: 'Fediverse hashtag', note: 'Used 310 made-up times this week' },
        { input: `${w}daily.example`, name: `${W} Daily`, where: 'Bluesky account', note: `One made-up ${w} picture a day` }, { input: `${w}.tumblr.com`, name: `${W} blog`, where: 'Tumblr blog', note: 'Made-up, for the demo' },
      ], more: [] };
    },
    async posts(src, { fresh = () => true } = {}) { return Array.from({ length: src.pulled ? 1 + (n % 2) : 3 }, () => make(src, n++)).filter(p => fresh(p.key)); },
    async download(url) { return FILES[url.slice(5)] || { skip: true }; },
    async fromLink() { throw userError('The demo never goes online. Send a file instead.'); },
  };
}

// Fill an empty demo store with a believable starting point: four people set up four different ways.
export async function seedDemo(store, feed) {
  const D = store.data, H = 36e5, now = Date.now();
  Object.assign(D.settings, { words: 'dryer', adsSkipped: 2, blockedCount: 1, repeats: 3 });
  for (const [name, preset] of [['You', 'me'], ['Maya', 'kid'], ['Jordan', 'teen'], ['Living room TV', 'tv']]) await feed.act('person_add', { name, preset });
  const [you, maya, jordan, tv] = D.people, all = D.people.map(p => p.id);
  maya.prefs.quiet = ''; jordan.prefs.quiet = ''; // so the demo works at any hour
  for (const [k, s] of SOURCES.entries()) D.creators.push({ id: store.id(), ...s, trust: k === 3 ? 'auto' : 'review', people: k === 0 ? [you.id, maya.id, jordan.id] : all, sort: 'hot', minScore: 0, perCheck: 0, pulled: now - 3 * H, added: 3, error: '', warn: '', tries: {}, fails: 0, next: 0 });
  const [pals, wholesome, cats, doodle] = D.creators;
  const add = (what, c, hours, ok, wait = [], more = {}) => {
    const [text, ids] = Array.isArray(what) ? what : [PICS[what][0], [what]], t = now - hours * H;
    const imgs = ids.map(id => { const f = FILES[id], file = `demo-${id}.${f.ext}`; return { file, hash: 'demo' + id, kind: f.kind, w: f.w, h: f.h, alt: text, loop: id === 'clip', bytes: store.writeImage(file, f.buf) }; });
    const x = { id: store.id(), key: 'seed-' + ids, creator: c.id, who: c.name, author: '', text, link: '', labels: [], nsfw: false, score: 20 + D.posts.length * 13, imgs, at: t, got: t, decided: ok.length ? t : 0, flag: '', ok, okAt: Object.fromEntries(ok.map(id => [id, t])), wait, shown: {}, saved: {}, hidden: {}, seen: {}, from: {}, ...more };
    x.flag = feed.flagFor(x); D.posts.push(x);
  };
  const grown = [you.id, tv.id], kids = [maya.id, jordan.id];
  add(0, pals, 5, grown, kids); add(1, wholesome, 4, grown, kids); add(2, pals, 3, grown, kids); add(8, cats, 2, grown, kids); add(EXTRA[0], wholesome, 1.5, grown, kids);
  add(3, doodle, 30, all); add(4, doodle, 28, all); add(EXTRA[1], doodle, 7, all); add(EXTRA[2], cats, 1, all);
  add(5, wholesome, 26, [you.id, jordan.id, tv.id]); add(6, cats, 24, [you.id, jordan.id, tv.id]); add(7, wholesome, 20, [you.id, jordan.id, tv.id]);
  add(9, cats, 8, grown); add(10, doodle, 6, all, [], { from: { [you.id]: 'Jordan' } });
  for (const [name, src, sent] of [['Cats', [cats, pals]], ['Doodles', [doodle], true], ['Feel-good', [wholesome]]]) await feed.act('profile', { person: you.id, name, src: src.map(c => c.id), sent });
  await feed.act('profile', { person: maya.id, name: 'Drawings', src: [doodle.id] });
  D.asks.push({ id: store.id(), person: maya.id, what: 'more penguin memes', at: now - 2 * H });
  D.lastPull = now - 3 * H; store.saveNow();
}
