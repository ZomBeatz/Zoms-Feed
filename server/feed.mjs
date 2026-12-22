// Everything Zom's Feed decides: where a post goes, who has to approve it, what each person sees
// and when, and what gets cleared out. `source` is where posts come from: the real sites, or the demo.
import crypto from 'node:crypto';
import * as AI from './ai.mjs';

const DAY = 864e5;
const pad = n => String(n).padStart(2, '0');
// Runs `fn` over `items`, at most `n` at a time.
export async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}
export const dayOf = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fail = (msg, status = 400) => { throw Object.assign(new Error(msg), { status }); };
const clamp = (v, lo, hi, dflt) => { const n = parseInt(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt; };
const uniq = a => [...new Set(a)];
const words = s => String(s || '').split(',').map(w => w.trim().toLowerCase()).filter(Boolean);

export const DEFAULT_SETTINGS = {
  ads: true, adsSkipped: 0, blockedCount: 0,
  words: '',            // curated feeds: hold posts with these words for review
  block: '',            // everyone: drop posts with these words
  nsfw: 'drop',         // posts a site marks as adult or sensitive: drop | hold | mark
  hours: 3, cap: 2000, perCheck: 15, maxAge: 3, video: true, videoMax: 40, dedupe: true,
  bridges: [],          // your own feed bridges (RSSHub, RSS-Bridge...), which may be on your network
  // Your own AI server (Ollama) looks at new pictures before they reach curated feeds.
  // who: curated (only curated feeds wait) | all (everyone waits). unchecked: hold | allow.
  ai: { on: false, url: '', model: 'llava', who: 'curated', unchecked: 'hold' },
  aiChecked: 0, aiHeld: 0,
};
export const LIGHT_WORDS = 'politics, election, trump, biden, president, war, gun, shooting, killed, dead, death, nsfw, porn, sex, drugs, cocaine, suicide, blood, gore, nazi, israel, gaza, ukraine, russia, nato, abortion';

export const DEFAULT_PREFS = {
  order: 'story',       // story (oldest new first) | newest | top | shuffle
  limit: 0,             // Everything mode: most memes per day, 0 for no limit
  autoplay: 0,          // seconds per meme, 0 to swipe yourself
  captions: true, source: true, links: false, save: true, ask: true, filters: true, hide: true,
  videos: true, sound: false, adult: false,
  quiet: '',            // "21:00-07:00" closes the feed overnight
};
export const PRESETS = {
  me: { label: 'Just me', note: 'Everything, newest first, with links to the original and the live filter.', mode: 'open', pack: 20, keep: 7, prefs: { order: 'newest', links: true, filters: true, adult: false } },
  kid: { label: 'Young kid', note: 'Curated, 5 a day, no links out, feed closes at night.', mode: 'curated', pack: 5, keep: 3, prefs: { order: 'story', links: false, filters: false, hide: true, sound: false, quiet: '20:00-07:00', adult: false } },
  teen: { label: 'Teen', note: 'Curated, 20 a day, live filter on, closes late at night.', mode: 'curated', pack: 20, keep: 5, prefs: { order: 'story', links: false, filters: true, quiet: '23:00-06:00', adult: false } },
  tv: { label: 'Party screen', note: 'Everything, shuffled, moves on every 8 seconds. For a TV or tablet.', mode: 'open', pack: 20, keep: 3, prefs: { order: 'shuffle', autoplay: 8, captions: true, source: true, save: false, ask: false, filters: false, hide: false, links: false, sound: false } },
};

// "21:00-07:00" → is it quiet time now, and when does it open?
export function quietNow(range, t) {
  const m = String(range || '').match(/^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/); if (!m) return null;
  const d = new Date(t), now = d.getHours() * 60 + d.getMinutes(), a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
  const quiet = a < b ? now >= a && now < b : now >= a || now < b;
  return quiet ? `${pad(m[3])}:${m[4]}` : null;
}

export function Feed(store, source, { now = () => Date.now() } = {}) {
  const D = store.data;
  migrate(D);
  // Servers you added yourself are the only places on your own network Zom's Feed will talk to.
  const applyTrust = () => source.trust?.([...D.settings.bridges, D.settings.ai.url].filter(Boolean));
  applyTrust();
  const undo = new Map();       // post id -> copy before the last change, for Undo
  let pulling = null, progress = null, lastResult = null;
  const adding = new Set();     // names of sources whose first posts are still coming in

  const person = id => D.people.find(p => p.id === id) || fail('That person was removed.', 404);
  const creator = id => D.creators.find(c => c.id === id) || fail('That source was removed.', 404);
  const post = id => D.posts.find(p => p.id === id) || fail('That post is gone.', 404);
  const ids = list => uniq((list || []).filter(id => D.people.some(p => p.id === id)));
  const byToken = t => D.people.find(x => x.token === t) || fail('This feed was removed or its link was changed. Ask for a new link.', 410);

  const hay = p => (p.text + ' ' + (p.media || p.imgs).map(i => i.alt).join(' ') + ' ' + (p.author || '')).toLowerCase();
  const hit = (p, list) => list.find(w => new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(hay(p)));
  function flagFor(p) {
    if (p.nsfw) return p.labels?.length ? 'Marked sensitive: ' + p.labels.join(', ') : 'The site marked this sensitive';
    const w = hit(p, words(D.settings.words));
    return w ? `Has the word “${w}”` : '';
  }
  // Who gets a post straight away (ok) and who it waits on your approval for (wait).
  function route(c, flag, nsfw, only = c.people) {
    const ok = [], wait = [];
    if (c.trust === 'paused') return { ok, wait };
    for (const id of ids(only)) {
      const p = D.people.find(x => x.id === id);
      if (p.muted?.includes(c.id)) continue;
      if (nsfw) {
        if (D.settings.nsfw === 'drop') continue;
        if (D.settings.nsfw === 'mark') { if (p.prefs.adult) ok.push(id); continue; }
        wait.push(id); continue;
      }
      if (p.mode === 'open') ok.push(id);
      else (c.trust === 'auto' && !flag ? ok : wait).push(id);
    }
    return { ok, wait };
  }

  // ---- the optional AI check ----
  // Runs after the pictures are downloaded and before anyone gets the post. Posts the AI marks
  // unsafe wait for you, with its reason. It never approves anything on its own.
  let aiBusy = Promise.resolve();
  async function aiCheck(c, todo) {
    const cfg = D.settings.ai;
    if (!cfg.on || !cfg.url || !cfg.model) return;
    const curated = id => D.people.find(p => p.id === id)?.mode === 'curated';
    for (const t of todo) {
      if (!t.media?.length) continue;
      // Only posts that would reach someone without your OK need a look.
      const watched = cfg.who === 'all' ? t.ok : t.ok.filter(curated);
      if (!watched.length) continue;
      const hold = why => { t.flag = t.flag || why; t.wait = [...new Set([...t.wait, ...watched])]; t.ok = t.ok.filter(id => !watched.includes(id)); };
      const pic = t.media.find(m => AI.canCheck(m.file.split('.').pop()));
      if (!pic) { t.ai = 'unchecked'; if (cfg.unchecked === 'hold') hold('The AI can’t look at videos or GIFs'); continue; }
      let v = null;
      // One picture at a time, so a small home server isn't swamped.
      const run = aiBusy.then(() => AI.check(cfg, store.readImage(pic.file)).catch(e => { c.aiError = e.message; return null; }));
      aiBusy = run.catch(() => {});
      v = await run;
      D.settings.aiChecked++;
      if (!v) { t.ai = 'unchecked'; if (cfg.unchecked === 'hold') hold('The AI check didn’t answer'); continue; }
      c.aiError = '';
      t.ai = v.safe ? 'safe' : 'unsafe';
      if (!v.safe) { D.settings.aiHeld++; hold('AI check: ' + (v.reason || 'might not be OK for kids')); }
    }
  }

  // ---- pulling new posts ----
  async function pullCreator(c) {
    if (c.trust === 'paused') return 0;
    let added = 0;
    const S = D.settings, first = !c.pulled;
    try {
      let list = await source.posts(c, c.newest || 0, { sort: c.sort });
      const keys = new Set(D.seenKeys);
      list = list.filter(p => !keys.has(p.key));
      if (!first && c.type !== 'folder') list = list.filter(p => !p.at || p.at > now() - S.maxAge * DAY);
      if (c.minScore) list = list.filter(p => (p.score || 0) >= c.minScore);
      list = list.slice(-(c.perCheck || S.perCheck)); // the newest few, so a busy source can't flood the feed
      // First decide what's wanted, then download in parallel, then add posts in order.
      const todo = [];
      // A post counts as handled once it's added or skipped on purpose. If its pictures fail to
      // download, it isn't, so it's tried again next time.
      const handled = p => { D.seenKeys.push(p.key); if (p.at) c.newest = Math.max(c.newest || 0, p.at); };
      for (const p of list) {
        if (S.ads && p.ad) { S.adsSkipped++; handled(p); continue; }
        if (hit(p, words(S.block))) { S.blockedCount++; handled(p); continue; }
        const flag = flagFor(p), { ok, wait } = route(c, flag, p.nsfw);
        if (ok.length || wait.length) todo.push({ p, flag, ok, wait }); else handled(p);
      }
      await pool(todo, 6, async t => {
        const got = await Promise.all(t.p.media.filter(m => m.kind !== 'video' || S.video).map(m => source.download(m.url, { video: S.videoMax * 1e6, kind: m.kind, local: c.type === 'folder' }).then(g => g && { g, m }, () => null)));
        t.media = got.filter(Boolean).map(({ g, m }) => {
          const h = crypto.createHash('sha1').update(g.buf).digest('hex').slice(0, 20);
          return { file: `${h}.${g.ext}`, hash: h, kind: g.kind, w: m.w || 0, h: m.h || 0, alt: m.alt || '', loop: !!m.loop, bytes: store.writeImage(`${h}.${g.ext}`, g.buf) };
        });
      });
      await aiCheck(c, todo);
      const seenFiles = new Set(D.seenFiles);
      let failed = 0;
      for (const { p, flag, ok, wait, media, ai } of todo) {
        const unused = () => media.forEach(m => { if (!D.posts.some(y => y.imgs.some(j => j.file === m.file))) store.removeImage(m.file); });
        if (!media.length) { failed++; continue; }
        handled(p);
        if (S.dedupe && media.every(m => seenFiles.has(m.hash))) { unused(); continue; } // the same meme, posted somewhere else
        media.forEach(m => { seenFiles.add(m.hash); D.seenFiles.push(m.hash); });
        const t = now();
        D.posts.push({ id: store.id(), key: p.key, creator: c.id, who: c.name, author: p.author || '', text: p.text || '', link: p.link || '', labels: p.labels || [], nsfw: !!p.nsfw, score: p.score || 0, imgs: media, at: p.at || t, got: t, decided: ok.length ? t : 0, flag, ok, wait, shown: {}, saved: {}, hidden: {}, ai: ai || '' });
        added++;
      }
      // Something failed this time: start the next check from the oldest one that didn't come in.
      if (failed) { const missed = todo.filter(t => !t.media.length).map(t => t.p.at).filter(Boolean); if (missed.length) c.newest = Math.min(c.newest, Math.min(...missed) - 1); }
      c.error = '';
    } catch (e) {
      c.error = e.user || e.status ? e.message : 'Couldn’t read this source.';
      if (!e.user && !e.status) console.error(e);
      if (e.offline) throw e;
    } finally {
      c.pulled = now(); c.added = (c.added || 0) + added;
      D.seenKeys = D.seenKeys.slice(-30000); D.seenFiles = D.seenFiles.slice(-30000);
      store.save();
    }
    return added;
  }
  async function pull(only) {
    if (pulling) return pulling;
    pulling = (async () => {
      let added = 0, problems = 0;
      const list = D.creators.filter(c => (!only || c.id === only) && c.trust !== 'paused');
      progress = { done: 0, total: list.length, added: 0, now: [] };
      try {
        let offline = null;
        await pool(list, 3, async c => {
          if (offline) return;
          progress.now.push(c.name);
          try { const n = await pullCreator(c); added += n; progress.added += n; } catch (e) { offline = e; }
          progress.now = progress.now.filter(x => x !== c.name); progress.done++;
          if (c.error) problems++;
        });
        if (offline) throw offline;
        lastResult = { added, problems, at: now() };
      } catch (e) { lastResult = { added, problems, error: e.message, at: now() }; throw e; }
      finally { if (!only) D.lastPull = now(); tidy(); store.save(); pulling = null; progress = null; }
      return { added, problems };
    })();
    return pulling;
  }

  // ---- what one person sees ----
  const cap = p => p.mode === 'curated' ? p.pack : p.prefs.limit;
  // A limited feed gets its daily batch handed out the first time it's asked for that day.
  function handOut(p) {
    const n = cap(p); if (!n) return;
    const t = dayOf(now()), mine = D.posts.filter(x => x.ok.includes(p.id) && !x.hidden?.[p.id]);
    const have = mine.filter(x => x.shown[p.id] === t).length;
    const next = mine.filter(x => !x.shown[p.id]).sort((a, b) => a.decided - b.decided).slice(0, Math.max(0, n - have));
    next.forEach(x => { x.shown[p.id] = t; });
    if (next.length) store.save();
  }
  function itemsFor(p) {
    const keep = dayOf(now() - (p.keep - 1) * DAY);
    const mine = D.posts.filter(x => x.ok.includes(p.id) && !x.hidden?.[p.id] && (p.prefs.videos || x.imgs.some(i => i.kind !== 'video')));
    if (!cap(p)) return mine.map(x => ({ x, day: x.shown[p.id] || dayOf(x.decided || x.got) })).filter(({ x, day }) => day >= keep || x.saved[p.id]).sort((a, b) => (b.x.decided || b.x.got) - (a.x.decided || a.x.got));
    return mine.filter(x => x.shown[p.id] && (x.shown[p.id] >= keep || x.saved[p.id])).map(x => ({ x, day: x.shown[p.id] })).sort((a, b) => b.day.localeCompare(a.day) || a.x.decided - b.x.decided);
  }
  const shape = ({ x, day }, p) => ({
    id: x.id, day, at: x.decided || x.got, saved: !!x.saved[p.id], score: x.score || 0, nsfw: !!x.nsfw,
    who: p.prefs.source ? x.who : '', author: p.prefs.source ? x.author : '', text: p.prefs.captions ? x.text : '',
    link: p.prefs.links ? x.link : '', src: x.creator, kind: x.imgs.some(i => i.kind === 'video') ? 'video' : x.imgs.some(i => /\.gif$/.test(i.file)) ? 'gif' : 'image',
    media: x.imgs.filter(i => p.prefs.videos || i.kind !== 'video').map(i => ({ src: '/img/' + i.file, kind: i.kind || 'image', w: i.w, h: i.h, loop: i.loop, alt: i.alt || 'Picture from ' + x.who })),
  });
  function feed(token) {
    const p = byToken(token);
    const opens = quietNow(p.prefs.quiet, now());
    const prefs = { ...p.prefs }; delete prefs.quiet;
    if (opens) return { name: p.name, mode: p.mode, today: dayOf(now()), prefs, closed: opens, items: [], sources: [] };
    handOut(p);
    const items = itemsFor(p).map(i => shape(i, p));
    const sources = uniq(items.map(i => i.src)).map(id => ({ id, name: D.creators.find(c => c.id === id)?.name || 'Sent by you' }));
    return { name: p.name, mode: p.mode, today: dayOf(now()), prefs, items, sources, left: cap(p) ? Math.max(0, cap(p) - items.filter(i => i.day === dayOf(now())).length) : null };
  }
  function viewer(token, action, b = {}) {
    const p = byToken(token);
    if (action === 'heart') {
      if (!p.prefs.save) fail('Saving is turned off for this feed.');
      const x = post(String(b.id)); if (!x.ok.includes(p.id)) fail('That post isn’t in this feed.', 404);
      x.saved[p.id] = !!b.on;
    } else if (action === 'hide') {
      if (!p.prefs.hide) fail('Hiding is turned off for this feed.');
      const x = post(String(b.id)); if (!x.ok.includes(p.id)) fail('That post isn’t in this feed.', 404);
      x.hidden ||= {}; x.hidden[p.id] = !b.undo;
      if (b.source && x.creator) p.muted = b.undo ? p.muted.filter(c => c !== x.creator) : uniq([...p.muted, x.creator]);
    } else if (action === 'ask') {
      if (!p.prefs.ask) fail('Asking is turned off for this feed.');
      const what = String(b.what || '').trim().slice(0, 100); if (!what) fail('Say who you’d like added.');
      D.asks.push({ id: store.id(), person: p.id, what, at: now() });
    } else fail('Unknown action.', 404);
    store.save(); return {};
  }

  // ---- clearing out ----
  const used = () => D.posts.reduce((n, x) => n + x.imgs.reduce((m, i) => m + (i.bytes || 0), 0), 0);
  function removePost(x) {
    D.posts = D.posts.filter(y => y !== x);
    for (const i of x.imgs) if (!D.posts.some(y => y.imgs.some(j => j.file === i.file))) store.removeImage(i.file);
  }
  function tidy() {
    const keep = Math.max(7, ...D.people.map(p => p.keep)) + 1, t = now();
    const kept = x => Object.values(x.saved).some(Boolean);
    for (const x of [...D.posts]) {
      if (kept(x) || x.wait.length) continue;
      if ((x.decided || x.got) < t - keep * DAY || (!x.ok.length && x.got < t - 2 * DAY)) removePost(x);
    }
    // Over the storage limit: oldest unsaved, already decided posts go first.
    const limit = D.settings.cap * 1e6;
    let total = used();
    for (const x of D.posts.filter(x => !x.wait.length && !kept(x)).sort((a, b) => a.got - b.got)) {
      if (total <= limit) break; total -= x.imgs.reduce((m, i) => m + (i.bytes || 0), 0); removePost(x);
    }
  }

  // ---- what the manager sees and does ----
  const mediaOut = x => x.imgs.map(i => ({ src: '/img/' + i.file, kind: i.kind || 'image', w: i.w, h: i.h, loop: i.loop, alt: i.alt || 'Picture from ' + x.who }));
  function state(base = '') {
    const t = dayOf(now());
    const waiting = D.posts.filter(x => x.wait.length).sort((a, b) => a.got - b.got);
    return {
      settings: { ...D.settings }, used: used(), lastPull: D.lastPull, pulling: !!pulling || adding.size > 0, progress: progress || (adding.size ? { done: 0, total: 0, added: 0, now: [...adding] } : null), lastResult, presets: PRESETS, lightWords: LIGHT_WORDS,
      people: D.people.map(p => {
        const items = itemsFor(p), ready = D.posts.filter(x => x.ok.includes(p.id) && !x.shown[p.id] && !x.hidden?.[p.id]).length;
        return { id: p.id, name: p.name, mode: p.mode, pack: p.pack, keep: p.keep, prefs: p.prefs, muted: p.muted.map(id => ({ id, name: D.creators.find(c => c.id === id)?.name || 'A removed source' })), link: base + '/f/' + p.token,
          today: items.filter(i => i.day === t).length, ready, count: items.length, saved: items.filter(i => i.x.saved[p.id]).length,
          items: items.slice(0, 12).map(i => ({ id: i.x.id, who: i.x.who, saved: !!i.x.saved[p.id], media: mediaOut(i.x) })) };
      }),
      creators: D.creators.map(c => {
        // How a source's posts are landing, so you can tell which ones to trust or drop.
        const mine = D.posts.filter(x => x.creator === c.id), count = o => Object.values(o || {}).filter(Boolean).length;
        return { ...c, waiting: waiting.filter(x => x.creator === c.id).length, shared: mine.filter(x => x.ok.length).length, hearts: mine.reduce((n, x) => n + count(x.saved), 0), hides: mine.reduce((n, x) => n + count(x.hidden), 0) };
      }),
      pending: waiting.slice(0, 60).map(x => ({ id: x.id, src: x.creator, who: x.who, author: x.author, text: x.text, flag: x.flag, link: x.link, wait: x.wait, score: x.score, ai: x.ai || '', media: mediaOut(x) })),
      waiting: waiting.length,
      asks: D.asks.map(a => ({ ...a, name: D.people.find(p => p.id === a.person)?.name || 'Someone' })),
      kinds: source.KINDS || {}, suggested: source.SUGGESTED || [],
    };
  }
  function decide(x, ok, people) {
    undo.set(x.id, structuredClone(x));
    const who = ok ? ids(people).filter(p => x.wait.includes(p)) : [];
    if (ok && !who.length) fail('Pick at least one person first.');
    x.ok = uniq([...x.ok, ...who]); x.wait = []; x.decided ||= now();
    return who;
  }
  const actions = {
    review({ id, ok, people }) { return { names: decide(post(String(id)), ok, people).map(id => person(id).name) }; },
    review_many({ ids: list, ok, people }) {
      const posts = (list || []).map(id => D.posts.find(p => p.id === String(id))).filter(x => x?.wait.length);
      const done = [];
      for (const x of posts) { const who = ok ? ids(people).filter(p => x.wait.includes(p)) : []; if (ok && !who.length) continue; decide(x, ok, who); done.push(x.id); }
      return { count: done.length, ids: done };
    },
    undo({ id }) {
      const list = [].concat(id).map(String); let n = 0;
      for (const one of list) { const before = undo.get(one); if (!before) continue; const i = D.posts.findIndex(x => x.id === one); if (i >= 0) { D.posts[i] = before; n++; } undo.delete(one); }
      if (!n) fail('Nothing to undo.');
    },
    takeback({ id, person: pid }) { const x = post(String(id)); undo.set(x.id, structuredClone(x)); x.ok = x.ok.filter(p => p !== pid); },
    // Website feeds exported from a feed reader (OPML). Each one is checked in the background.
    async opml({ text }) {
      const urls = uniq([...String(text || '').matchAll(/<outline\b[^>]*?\bxmlUrl\s*=\s*("([^"]*)"|'([^']*)')/gi)].map(m => (m[2] ?? m[3]).replace(/&amp;/g, '&').trim()).filter(u => /^https?:\/\//i.test(u)));
      if (!urls.length) fail('No website feeds found in that file.');
      if (urls.length > 100) fail('That file has more than 100 feeds. Split it up and add them in parts.');
      const added = [], skipped = [];
      await pool(urls, 4, async u => {
        try { added.push((await actions.creator_add({ input: u, background: true })).name); }
        catch (e) { skipped.push(u + ': ' + e.message); }
      });
      return { added, skipped };
    },
    async creator_add({ input, handle, people, background }) {
      const pr = await source.profile(input ?? handle).catch(e => fail(e.message, e.offline ? 503 : 400));
      const dup = D.creators.find(c => c.type === pr.type && c.ref === pr.ref);
      if (dup) fail(`You already follow ${dup.name}.`);
      const c = { id: store.id(), type: pr.type, ref: pr.ref, name: String(pr.name || pr.handle).slice(0, 80), handle: pr.handle || '', url: /^https:\/\//.test(pr.url) ? pr.url : '', trust: 'review', people: people ? ids(people) : D.people.map(p => p.id), sort: 'hot', minScore: 0, perCheck: 0, pulled: 0, newest: 0, added: 0, error: '', warn: pr.warn || '' };
      D.creators.push(c); store.save();
      if (background) {
        adding.add(c.name);
        pullCreator(c).then(n => { lastResult = { added: n, problems: c.error ? 1 : 0, at: now(), name: c.name }; }, () => {}).finally(() => adding.delete(c.name));
        return { name: c.name, started: true };
      }
      const added = await pullCreator(c).catch(() => 0);
      return { name: c.name, added, error: c.error };
    },
    creator_set({ id, trust, people, sort, minScore, perCheck, name }) {
      const c = creator(String(id));
      if (trust) c.trust = ['review', 'auto', 'paused'].includes(trust) ? trust : fail('Unknown setting.');
      if (sort) c.sort = ['hot', 'top', 'new'].includes(sort) ? sort : 'hot';
      if (minScore !== undefined) c.minScore = clamp(minScore, 0, 1e6, 0);
      if (perCheck !== undefined) c.perCheck = clamp(perCheck, 0, 50, 0);
      if (name !== undefined && String(name).trim()) c.name = String(name).trim().slice(0, 80);
      if (people) {
        const had = c.people; c.people = ids(people);
        // Someone new gets the posts that are still around, under the usual rules.
        for (const x of D.posts.filter(x => x.creator === c.id)) {
          x.wait = x.wait.filter(p => c.people.includes(p));
          const fresh = c.people.filter(p => !had.includes(p) && !x.ok.includes(p));
          const r = route(c, x.flag, x.nsfw, fresh); x.ok = uniq([...x.ok, ...r.ok]); x.wait = uniq([...x.wait, ...r.wait]);
        }
      }
    },
    creator_del({ id }) { const c = creator(String(id)); D.creators = D.creators.filter(x => x !== c); D.posts.filter(x => x.creator === c.id).forEach(x => { x.wait = []; }); D.people.forEach(p => { p.muted = p.muted.filter(m => m !== c.id); }); },
    person_add({ name, mode, preset }) {
      name = String(name || '').trim().slice(0, 30); if (!name) fail('Give them a name.');
      const pr = PRESETS[preset];
      const p = { id: store.id(), name, mode: pr?.mode || (mode === 'open' ? 'open' : 'curated'), pack: pr?.pack || 5, keep: pr?.keep || 5, token: store.token(), at: now(), muted: [], prefs: { ...DEFAULT_PREFS, ...(pr?.prefs || {}) } };
      D.people.push(p); D.creators.forEach(c => c.people.push(p.id));
      return { name, id: p.id };
    },
    person_set({ id, mode, pack, keep, relink, name, prefs, preset, unmute }) {
      const p = person(String(id));
      if (name !== undefined && String(name).trim()) p.name = String(name).trim().slice(0, 30);
      if (pack !== undefined) p.pack = clamp(pack, 1, 200, 5);
      if (keep !== undefined) p.keep = clamp(keep, 1, 60, 5);
      if (relink) p.token = store.token();
      if (unmute) p.muted = p.muted.filter(m => m !== unmute);
      const pr = PRESETS[preset];
      if (pr) { p.pack = pr.pack; p.keep = pr.keep; p.prefs = { ...DEFAULT_PREFS, ...pr.prefs }; mode = pr.mode; }
      if (prefs) for (const [k, v] of Object.entries(prefs)) {
        if (!(k in DEFAULT_PREFS)) continue;
        const d = DEFAULT_PREFS[k];
        p.prefs[k] = typeof d === 'boolean' ? !!v : typeof d === 'number' ? clamp(v, 0, k === 'autoplay' ? 120 : 500, d)
          : k === 'order' ? (['story', 'newest', 'top', 'shuffle'].includes(v) ? v : 'story')
          : k === 'quiet' ? (v === '' || /^\d{1,2}:\d{2}-\d{1,2}:\d{2}$/.test(v) ? v : fail('Quiet hours look like 21:00-07:00.')) : d;
      }
      if (mode && mode !== p.mode) {
        p.mode = mode === 'open' ? 'open' : 'curated';
        for (const x of D.posts) {
          if (p.mode === 'open' && x.wait.includes(p.id) && !x.nsfw) { x.wait = x.wait.filter(k => k !== p.id); x.ok.push(p.id); x.decided ||= now(); }
          if (p.mode === 'curated' && x.ok.includes(p.id) && !x.shown[p.id]) { x.ok = x.ok.filter(k => k !== p.id); x.wait.push(p.id); }
        }
      }
    },
    person_del({ id }) {
      const p = person(String(id));
      D.people = D.people.filter(x => x !== p);
      D.creators.forEach(c => { c.people = c.people.filter(k => k !== p.id); });
      D.posts.forEach(x => { x.ok = x.ok.filter(k => k !== p.id); x.wait = x.wait.filter(k => k !== p.id); delete x.saved[p.id]; delete x.shown[p.id]; if (x.hidden) delete x.hidden[p.id]; });
      D.asks = D.asks.filter(a => a.person !== p.id);
    },
    ask_del({ id }) { D.asks = D.asks.filter(a => a.id !== String(id)); },
    settings(b) {
      const s = D.settings;
      // Check the addresses first, so a typo there doesn't leave half the rules saved.
      const bridges = b.bridges !== undefined ? cleanBridges(b.bridges) : null;
      const ai = b.ai !== undefined ? cleanAI({ ...s.ai, ...b.ai }) : null;
      for (const k of ['ads', 'video', 'dedupe']) if (b[k] !== undefined) s[k] = !!b[k];
      if (b.words !== undefined) s.words = String(b.words).slice(0, 2000);
      if (b.block !== undefined) s.block = String(b.block).slice(0, 2000);
      if (b.nsfw !== undefined) s.nsfw = ['drop', 'hold', 'mark'].includes(b.nsfw) ? b.nsfw : 'drop';
      if (b.hours !== undefined) s.hours = clamp(b.hours, 1, 168, 3);
      if (b.cap !== undefined) s.cap = clamp(b.cap, 50, 1e6, 2000);
      if (b.perCheck !== undefined) s.perCheck = clamp(b.perCheck, 1, 50, 15);
      if (b.maxAge !== undefined) s.maxAge = clamp(b.maxAge, 1, 60, 3);
      if (b.videoMax !== undefined) s.videoMax = clamp(b.videoMax, 1, 200, 40);
      if (bridges) s.bridges = bridges;
      if (ai) s.ai = ai;
      applyTrust();
      tidy();
    },
    // Checks that your AI server answers and has the model you picked.
    async ai_test(b) {
      const cfg = cleanAI({ ...D.settings.ai, ...(b || {}) });
      if (!cfg.url) fail('Add your AI server’s address first, like http://192.168.1.20:11434');
      source.trust?.([...D.settings.bridges, D.settings.ai.url, cfg.url].filter(Boolean));
      try {
        const have = await AI.models(cfg).catch(e => fail(e.message));
        const found = have.some(n => n === cfg.model || n.split(':')[0] === cfg.model.split(':')[0]);
        return { models: have, found, message: found ? `It works. ${cfg.model} is ready.` : have.length ? `The server answered, but it doesn’t have ${cfg.model}. It has: ${have.slice(0, 8).join(', ')}.` : `The server answered, but it has no models yet. On that computer, run: ollama pull ${cfg.model}` };
      } finally { applyTrust(); }
    },
    // A backup holds the setup (people, their links, sources and rules), not the pictures.
    restore({ backup }) {
      const b = typeof backup === 'string' ? (() => { try { return JSON.parse(backup); } catch { fail('That file isn’t a Zom’s Feed backup.'); } })() : backup;
      if (b?.app !== 'zoms-feed' || !Array.isArray(b.people) || !Array.isArray(b.creators)) fail('That file isn’t a Zom’s Feed backup.');
      const keep = { adsSkipped: D.settings.adsSkipped, blockedCount: D.settings.blockedCount };
      D.settings = { ...DEFAULT_SETTINGS, ...(b.settings || {}), ...keep };
      D.people = b.people.filter(p => p?.id && p.name && /^[\w-]{10,}$/.test(p.token || '')).map(p => ({ id: String(p.id), name: String(p.name).slice(0, 30), mode: p.mode === 'open' ? 'open' : 'curated', pack: clamp(p.pack, 1, 200, 5), keep: clamp(p.keep, 1, 60, 5), token: p.token, at: p.at || now(), muted: Array.isArray(p.muted) ? p.muted.map(String) : [], prefs: { ...DEFAULT_PREFS, ...(p.prefs || {}) } }));
      D.creators = b.creators.filter(c => c?.id && c.type && c.ref).map(c => ({ ...c, id: String(c.id), people: (c.people || []).map(String), pulled: 0, newest: 0, error: '' }));
      D.asks = Array.isArray(b.asks) ? b.asks : [];
      D.seq = Math.max(D.seq, ...[...D.people, ...D.creators].map(x => parseInt(x.id) || 0));
      const known = new Set(D.people.map(p => p.id));
      D.posts.forEach(x => { x.ok = x.ok.filter(k => known.has(k)); x.wait = x.wait.filter(k => known.has(k)); });
      migrate(D); applyTrust();
      return { people: D.people.length, sources: D.creators.length };
    },
    upload({ data, people }) {
      const buf = Buffer.from(String(data || ''), 'base64');
      if (buf.length > 60e6) fail('That file is too big. The limit is 60 MB.');
      const t0 = source.sniff?.(buf) || fail('That file isn’t a picture or video Zom’s Feed can show.');
      const who = ids(people); if (!who.length) fail('Pick at least one person first.');
      const h = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 20), file = `${h}.${t0.ext}`;
      const t = now();
      D.posts.push({ id: store.id(), key: 'upload-' + h, creator: '', who: 'Sent by you', author: '', text: '', link: '', labels: [], nsfw: false, score: 0, imgs: [{ file, hash: h, kind: t0.kind, w: 0, h: 0, alt: t0.kind === 'video' ? 'Video sent by you' : 'Picture sent by you', bytes: store.writeImage(file, buf) }], at: t, got: t, decided: t, flag: '', ok: who, wait: [], shown: {}, saved: {}, hidden: {} });
    },
  };
  async function act(name, body = {}) {
    if (name === 'pull') {
      const run = pull(body.id ? String(body.id) : undefined);
      if (body.background) { run.catch(() => {}); return { started: true }; }
      return run;
    }
    const fn = actions[name] || fail('Unknown action.', 404);
    const r = await fn(body);
    store.save();
    return r || {};
  }
  const nameFor = token => byToken(token).name;
  const backup = () => ({ app: 'zoms-feed', made: new Date(now()).toISOString(), settings: D.settings, people: D.people, creators: D.creators.map(({ pulled, newest, error, added, ...c }) => c), asks: D.asks });
  return { state, act, feed, viewer, nameFor, backup, pull, tidy, route, flagFor, get pulling() { return !!pulling; } };
}

// Feed bridges you run yourself, one address per line. Only their exact origins are trusted.
export function cleanBridges(v) {
  const list = (Array.isArray(v) ? v : String(v || '').split(/[\s,]+/)).map(x => String(x).trim()).filter(Boolean);
  const out = [];
  for (const x of list.slice(0, 10)) {
    let u; try { u = new URL(x); } catch { fail(`“${x.slice(0, 60)}” isn’t a web address. Bridges look like http://192.168.1.20:1200`); }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) fail('Bridges need a plain http or https address, with no name or password in it.');
    out.push(u.href.replace(/\/+$/, ''));
  }
  return [...new Set(out)];
}
export function cleanAI(a = {}) {
  let url = String(a.url || '').trim().replace(/\/+$/, '');
  if (url) { let u; try { u = new URL(url); } catch { fail('The AI server address should look like http://192.168.1.20:11434'); } if (!/^https?:$/.test(u.protocol) || u.username || u.password) fail('The AI server needs a plain http or https address.'); url = u.origin; }
  return { on: !!a.on && !!url, url, model: String(a.model || 'llava').trim().slice(0, 80) || 'llava', who: a.who === 'all' ? 'all' : 'curated', unchecked: a.unchecked === 'allow' ? 'allow' : 'hold' };
}

// Bring data from an older version up to date.
function migrate(D) {
  D.settings = { ...DEFAULT_SETTINGS, ...D.settings };
  try { D.settings.bridges = cleanBridges(D.settings.bridges || []); } catch { D.settings.bridges = []; }
  try { D.settings.ai = cleanAI({ ...DEFAULT_SETTINGS.ai, ...(D.settings.ai || {}) }); } catch { D.settings.ai = { ...DEFAULT_SETTINGS.ai }; }
  D.seenKeys ||= []; D.seenFiles ||= []; delete D.seen;
  for (const c of D.creators) { if (!c.type) { c.type = 'bluesky'; c.ref = c.did || c.handle; } c.sort ||= 'hot'; c.minScore ||= 0; c.perCheck ||= 0; c.warn ||= ''; }
  for (const p of D.people) { p.prefs = { ...DEFAULT_PREFS, ...(p.prefs || {}) }; p.muted ||= []; }
  for (const x of D.posts) { x.hidden ||= {}; x.imgs.forEach(i => { i.kind ||= 'image'; }); x.nsfw ??= !!x.labels?.length; x.score ||= 0; x.author ||= ''; }
}
