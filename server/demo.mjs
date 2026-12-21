import { sniff as realSniff } from './net.mjs';
// The demo: made-up people, made-up creators and pictures drawn right here. It never goes online,
// and its data lives in a temporary folder that's thrown away when you stop it.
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
const SOURCES = [
  { type: 'bluesky', ref: 'did:demo:pixelpals', name: 'Pixel Pals', handle: 'pixelpals.example', url: '' },
  { type: 'lemmy', ref: 'demo.example|wholesome', name: 'Wholesome Memes', handle: 'c/wholesome@demo.example', url: '' },
  { type: 'mastodon-tag', ref: 'demo.example|catsofdemo', name: '#catsofdemo', handle: '#catsofdemo on demo.example', url: '' },
  { type: 'tumblr', ref: 'dailydoodle', name: 'Daily Doodle', handle: 'dailydoodle.tumblr.com', url: '' },
];
// The demo's own drawings are SVG. Anything you upload is checked the normal way, and SVG uploads aren't allowed.
const sniff = buf => realSniff(buf);

// A pretend internet: every check brings one or two new made-up posts from each source.
export function demoSource() {
  let n = 5;
  return {
    KINDS: { 'bluesky': 'Bluesky account', 'bluesky-feed': 'Bluesky feed', 'lemmy': 'Lemmy community', 'mastodon': 'Mastodon account', 'mastodon-tag': 'Mastodon hashtag', 'tumblr': 'Tumblr blog', 'rss': 'Website feed', 'folder': 'Folder on this computer' },
    SUGGESTED: [
      { input: 'c/wholesome@demo.example', name: 'Wholesome Memes', where: 'Lemmy', note: 'Made-up, for the demo.', kid: true },
      { input: '#dogsofdemo@demo.example', name: 'Dogs of Demo', where: 'Mastodon', note: 'Made-up, for the demo.', kid: true },
      { input: 'sillyscience.tumblr.com', name: 'Silly Science', where: 'Tumblr', note: 'Made-up, for the demo.', kid: true },
    ],
    sniff,
    async profile(input) {
      const s = String(input || '').trim();
      if (!s) throw Object.assign(new Error('Paste a link, handle or name.'), { user: true });
      if (/reddit/i.test(s)) throw Object.assign(new Error('Reddit only shows posts to apps that sign in, so Zom’s Feed can’t follow Reddit.'), { user: true });
      const type = s.startsWith('#') ? 'mastodon-tag' : s.startsWith('c/') ? 'lemmy' : /tumblr/.test(s) ? 'tumblr' : /^https:/.test(s) ? 'rss' : 'bluesky';
      const base = (/^https?:/i.test(s) ? s.replace(/^https?:\/\/(www\.)?/i, '') : s).replace(/^[#@]|^c\//, '').split(/[@./]/)[0];
      const name = type === 'mastodon-tag' ? '#' + base : base.replace(/^./, c => c.toUpperCase()).replace(/([a-z])([A-Z])/g, '$1 $2');
      return { type, ref: 'demo|' + s.toLowerCase(), name, handle: s, url: '' };
    },
    async posts(src, since) {
      const out = [], t = Date.now();
      for (let k = 0; k < 1 + (n % 2); k++) {
        const i = n % PICS.length, [text] = PICS[i];
        out.push({ key: `demo-${src.ref}-${n}`, at: t + k, text, media: [{ url: 'demo:' + i, kind: 'image', w: 600, h: 600, alt: text }], ad: false, nsfw: false, labels: [], link: '', score: 10 + (n * 7) % 90, author: '' });
        n++;
      }
      return out.filter(p => p.at > since);
    },
    async download(url) { const i = +url.split(':')[1]; return { buf: Buffer.from(PICS[i][1]), ext: 'svg', kind: 'image' }; },
  };
}

// Fill an empty demo store with a believable starting point: four people set up four different ways.
export async function seedDemo(store, feed) {
  const D = store.data, H = 36e5, now = Date.now();
  D.settings.words = 'dryer'; D.settings.adsSkipped = 2; D.settings.blockedCount = 1;
  await feed.act('person_add', { name: 'You', preset: 'me' });
  await feed.act('person_add', { name: 'Maya', preset: 'kid' });
  await feed.act('person_add', { name: 'Jordan', preset: 'teen' });
  await feed.act('person_add', { name: 'Living room TV', preset: 'tv' });
  const [you, maya, jordan, tv] = D.people;
  maya.prefs.quiet = ''; // so the demo shows a curated feed at any hour. Jordan keeps the Teen quiet hours.
  const everyone = D.people.map(p => p.id);
  for (const [k, s] of SOURCES.entries()) D.creators.push({ id: store.id(), ...s, trust: k === 3 ? 'auto' : 'review', people: k === 0 ? [you.id, maya.id, jordan.id] : everyone, sort: 'hot', minScore: 0, perCheck: 0, pulled: now - 3 * H, newest: now, added: 3, error: '', warn: '' });
  const [pals, wholesome, cats, doodle] = D.creators;
  const add = (i, c, hours, extra) => {
    const [text, svg] = PICS[i], file = `demo-${i}.svg`;
    const bytes = store.writeImage(file, Buffer.from(svg));
    const x = { id: store.id(), key: 'seed-' + i, creator: c.id, who: c.name, author: '', text, link: '', labels: [], nsfw: false, score: 20 + i * 13, imgs: [{ file, hash: 'demo' + i, kind: 'image', w: 600, h: 600, alt: text, bytes }], at: now - hours * H, got: now - hours * H, decided: now - hours * H, flag: '', ok: [], wait: [], shown: {}, saved: {}, hidden: {}, ...extra };
    x.flag = feed.flagFor(x); D.posts.push(x);
  };
  add(0, pals, 5, { ok: [you.id, tv.id], wait: [maya.id, jordan.id] });
  add(1, wholesome, 4, { ok: [you.id, tv.id], wait: [maya.id, jordan.id] });
  add(2, pals, 3, { ok: [you.id, tv.id], wait: [maya.id, jordan.id] });
  add(8, cats, 2, { ok: [you.id, tv.id], wait: [maya.id, jordan.id] });
  add(3, doodle, 30, { ok: [you.id, maya.id, jordan.id, tv.id] });
  add(4, doodle, 28, { ok: [you.id, maya.id, jordan.id, tv.id], shown: { maya: '' } });
  add(5, wholesome, 26, { ok: [you.id, jordan.id, tv.id] });
  add(6, cats, 24, { ok: [you.id, jordan.id, tv.id] });
  add(7, wholesome, 20, { ok: [you.id, jordan.id, tv.id] });
  add(9, cats, 8, { ok: [you.id, tv.id] });
  add(10, doodle, 6, { ok: [you.id, maya.id, jordan.id, tv.id] });
  for (const x of D.posts) delete x.shown.maya;
  D.asks.push({ id: store.id(), person: maya.id, what: 'more penguin memes', at: now - 2 * H });
  D.lastPull = now - 3 * H;
  store.saveNow();
}
