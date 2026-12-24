// Everything Zom's Feed decides: where a post goes, who has to approve it, what each person sees
// and when, and what gets cleared out. `source` is where posts come from: the real sites, or the demo.
import crypto from 'node:crypto';
import { DEFAULT_PREFS, DEFAULT_SETTINGS, LIGHT_WORDS, LIMITS, ORDERS, PRESETS } from './defaults.mjs';
import { coded, tooYoung } from './grown.mjs';
import { look, same } from './look.mjs';
import * as AI from './ai.mjs';

export { DEFAULT_PREFS, DEFAULT_SETTINGS, PRESETS };
const DAY = 864e5, TRIES = 3, MOST_PROFILES = 20;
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
const sha = (b, n) => crypto.createHash('sha1').update(b).digest('hex').slice(0, n);
const MADE_BY_AI = /#(ai ?art\w*|ai ?generated|aigenerated|genai|generativeai|midjourney|stablediffusion|dalle\d?|sora\d?|nanobanana|aivideo|aiimage)\b/i;

// Takes turns: one from each source, then around again, so a busy source doesn't come in one long block.
export function takeTurns(list, from) {
  const piles = new Map(); for (const x of list) { const k = from(x); piles.has(k) ? piles.get(k).push(x) : piles.set(k, [x]); }
  const out = []; for (let i = 0; out.length < list.length; i++) for (const p of piles.values()) if (i < p.length) out.push(p[i]);
  return out;
}

// "21:00-07:00": is it quiet time now, and when does it open?
const QUIET = /^([01]?\d|2[0-3]):([0-5]\d)-([01]?\d|2[0-3]):([0-5]\d)$/;
export function quietNow(range, t) {
  const m = String(range || '').match(QUIET); if (!m) return null;
  const d = new Date(t), now = d.getHours() * 60 + d.getMinutes(), a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
  const quiet = a < b ? now >= a && now < b : a > b && (now >= a || now < b);
  return quiet ? `${pad(m[3])}:${m[4]}` : null;
}
// Walls of hashtags at the end of a caption are for search engines, not people.
// Neither are lines that are only a web address, or that say where a post was copied from.
const NOISE = /^[ \t(]*(?:https?:\/\/\S+|(?:cross-?posted from|submitted by|view this on|read more on)\b.*|.{1,60} on ArtStation)[ \t)]*$/gim;
export const tidyText = s => String(s || '').replace(NOISE, '').replace(/(?:(?:^|\s+)#[\p{L}\p{N}_]+){2,}\s*$/u, '').replace(/\n{3,}/g, '\n\n').trim();

export function Feed(store, source, { now = () => Date.now() } = {}) {
  const D = store.data;
  migrate(D);
  const undo = new Map();       // post id -> copy before the last change, for Undo
  const busy = new Map();       // source id -> the check that's running for it, so it never runs twice at once
  const peeks = new Map();      // pictures shown in a preview, kept in memory for a few minutes
  let pulling = null, progress = null, lastResult = null;
  // Servers you added yourself are the only places on your own network Zom's Feed will talk to.
  const applyTrust = () => source.trust?.([...D.settings.bridges, D.settings.ai.url].filter(Boolean));
  applyTrust();

  const person = id => D.people.find(p => p.id === id) || fail('That person was removed.', 404);
  const creator = id => D.creators.find(c => c.id === id) || fail('That source was removed.', 404);
  const post = id => D.posts.find(p => p.id === id) || fail('That post is gone.', 404);
  const ids = list => uniq((list || []).filter(id => D.people.some(p => p.id === id)));
  const byToken = t => D.people.find(x => x.token === t) || fail('This feed was removed or its link was changed. Ask for a new link.', 410);
  const traits = c => source.traits?.(c) || {};
  const remember = (x, copy = structuredClone(x)) => { undo.delete(x.id); undo.set(x.id, copy); if (undo.size > 500) undo.delete(undo.keys().next().value); };

  const hay = p => (p.text + ' ' + (p.media || p.imgs).map(i => i.alt).join(' ') + ' ' + (p.author || '')).toLowerCase();
  const hit = (p, list) => { const h = hay(p); return list.find(w => new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'iu').test(h)); };
  const noAdult = () => D.settings.nsfw === 'drop';
  // Everything from an adult source counts as adult, marked or not. And some things never get in.
  const about = p => [p.text, p.author, ...(p.labels || []), ...p.media.map(m => m.alt)].join(' ');
  const mark = (c, list) => { for (const p of list) p.nsfw ||= !!c.adult; return list; };
  const banned = p => p.nsfw ? tooYoung(about(p)) : coded(about(p));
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
  // When a post reached someone. That's what "newest" and "days kept" go by, not when it was first found.
  const give = (x, who, t = now()) => { for (const id of who) if (!x.ok.includes(id)) { x.ok.push(id); x.okAt[id] = t; } x.wait = x.wait.filter(id => !x.ok.includes(id)); if (x.ok.length) x.decided ||= t; };
  const when = (x, p) => x.okAt?.[p.id] || x.decided || x.got;
  const curated = id => D.people.find(p => p.id === id)?.mode === 'curated';
  // With the AI check on, a post that nobody needed checked before still can't slip into a feed it watches over.
  const unsure = (x, id) => { const { on, who, unchecked } = D.settings.ai; return on && (who === 'all' || curated(id)) && x.ai !== 'safe' && !(x.ai === 'unchecked' && unchecked === 'allow'); };
  const offer = (c, x, fresh) => { const r = route(c, x.flag, x.nsfw, fresh.filter(id => !x.ok.includes(id))); r.wait.push(...r.ok.filter(id => unsure(x, id))); r.ok = r.ok.filter(id => !unsure(x, id)); give(x, r.ok); x.wait = uniq([...x.wait, ...r.wait]); };

  // ---- the optional AI check ----
  // Looks at a new post before anyone gets it. What it isn't sure about waits for you, with its
  // reason. It never approves anything on its own.
  let aiLine = Promise.resolve();
  async function aiCheck(c, t) {
    const cfg = D.settings.ai; if (!cfg.on || !cfg.url) return;
    const watched = cfg.who === 'all' ? t.ok : t.ok.filter(curated); if (!watched.length) return; // the rest waits for your OK anyway
    const hold = why => { t.flag ||= why; t.wait = uniq([...t.wait, ...watched]); t.ok = t.ok.filter(id => !watched.includes(id)); };
    const pics = t.media.filter(m => AI.canCheck(m.file.split('.').pop()));
    let v = { safe: true };
    // One picture at a time, so a small home server isn't swamped.
    for (const m of pics) {
      const run = aiLine.then(async () => { if (await AI.blind(cfg)) throw new Error(`${cfg.model} can’t see pictures. Pick another model in Settings.`); return AI.check(cfg, store.readImage(m.file)); }).then(r => { c.aiError = ''; return r; }, e => { c.aiError = e.message; return null; });
      aiLine = run; v = await run; D.settings.aiChecked++; if (!v?.safe) break;
    }
    t.ai = !v || (v.safe && pics.length < t.media.length) ? 'unchecked' : v.safe ? 'safe' : 'unsafe';
    if (t.ai === 'unsafe') { D.settings.aiHeld++; hold('AI check: ' + (v.reason || 'might not be OK for kids')); }
    if (t.ai === 'unchecked' && cfg.unchecked === 'hold') hold(v ? 'The AI can’t look at videos or GIFs' : 'The AI check didn’t answer');
  }

  // ---- pulling new posts ----
  function pullCreator(c) {
    if (c.trust === 'paused' || !ids(c.people).length) return Promise.resolve(0); // with nobody to get them, posts would only be thrown away
    if (!busy.has(c.id)) busy.set(c.id, readSource(c).finally(() => busy.delete(c.id)));
    return busy.get(c.id);
  }
  async function readSource(c) {
    let added = 0;
    const S = D.settings, first = !c.pulled, T = traits(c);
    try {
      const keys = new Set(D.seenKeys), n = c.perCheck || S.perCheck, block = words(S.block);
      // A post counts as handled once it's added or skipped on purpose. If its pictures fail to
      // download, it isn't, so it's tried again next time.
      const handled = p => { D.seenKeys.push(p.key); keys.add(p.key); delete c.tries[p.key]; };
      const list = mark(c, await source.posts(c, { sort: c.sort, fresh: k => !keys.has(k) })).filter(p => !keys.has(p.key) && (keys.has('~' + p.key) ? false : keys.add('~' + p.key)));
      let want = [];
      for (const p of list) {
        if (!first && !T.ageless && p.at && p.at <= now() - S.maxAge * DAY) continue;
        if (c.minScore && (p.score || 0) < c.minScore) continue;                          // it may still get there
        if (S.ads && p.ad) { S.adsSkipped++; handled(p); continue; }
        if (banned(p) || hit(p, block) || (S.noai && (p.ai || MADE_BY_AI.test(p.text)))) { S.blockedCount++; handled(p); continue; }
        const media = p.media.filter(m => m.kind !== 'video' || S.video); if (!media.length) continue;
        const flag = flagFor(p), { ok, wait } = route(c, flag, p.nsfw);
        if (ok.length || wait.length) want.push({ p, flag, ok, wait, from: media }); else handled(p);
      }
      // Only a few at a time, so a busy source can't flood the feed: the best ones from a ranked list,
      // the newest ones from anything else. Then they're added in time order.
      want = (T.ranked ? want.slice(0, n) : want.slice(-n)).sort((a, b) => a.p.at - b.p.at);
      const files = new Set(D.seenFiles), link = m => 'u' + sha(m.url, 19);
      await pool(want, 6, async t => {
        if (S.dedupe && t.from.every(m => files.has(link(m)))) { t.repeat = true; return; } // the very same file, shared somewhere else
        const got = await Promise.all(t.from.map(async m => {
          const g = await source.download(m.url, { video: S.videoMax * 1e6, kind: m.kind, backup: m.backup, local: c.type === 'folder' }).catch(() => null);
          if (!g?.buf) return g;
          const hash = sha(g.buf, 20), file = `${hash}.${g.ext}`, { w, h, print } = look(g.buf, g.ext);
          if (g.kind === 'image' && w && w < 90 && h < 90) return { skip: true };           // an icon or a counter, not a picture
          return { file, hash, print, kind: g.kind, w: w || m.w || 0, h: h || m.h || 0, alt: m.alt || '', loop: !!m.loop, bytes: store.writeImage(file, g.buf), link: link(m) };
        }));
        t.media = got.filter(g => g?.file); t.gone = got.every(g => g?.skip);
      });
      const prints = D.prints, tries = {};
      const removed = () => !D.creators.some(y => y.id === c.id);                           // while it was being read
      const known = m => files.has(m.hash) || (m.print && prints.some(p => same(p, m)));
      for (const t of want) {
        const { p, media = [], repeat, gone } = t;
        const unused = () => media.forEach(m => { if (!D.posts.some(y => y.imgs.some(j => j.file === m.file))) store.removeImage(m.file); });
        if (removed()) { unused(); continue; }
        if (repeat) { S.repeats++; handled(p); continue; }
        if (!media.length) { const k = (c.tries[p.key] || 0) + 1; if (gone || k >= TRIES) handled(p); else tries[p.key] = k; continue; }
        const again = S.dedupe && media.every(known);
        for (const m of media) { files.add(m.hash); files.add(m.link); D.seenFiles.push(m.hash, m.link); if (m.print && !again) prints.push({ w: m.w, h: m.h, print: m.print }); }
        if (!again) { await aiCheck(c, t); if (removed()) { unused(); continue; } }
        handled(p);
        if (again) { S.repeats++; unused(); continue; }                                     // the same meme, posted somewhere else
        // Checking can take minutes. If someone was removed or switched to Curated meanwhile, that counts.
        const still = route(c, t.flag, p.nsfw), ok = still.ok.filter(id => !t.wait.includes(id) && !unsure(t, id)), wait = [...still.ok.filter(id => !ok.includes(id)), ...still.wait];
        if (!ok.length && !wait.length) { unused(); continue; }
        const at = now(), { flag } = t, x = { id: store.id(), key: p.key, creator: c.id, who: c.name, author: p.author || '', text: p.text || '', link: p.link || '', labels: p.labels || [], nsfw: !!p.nsfw, score: p.score || 0, imgs: media.map(({ link, print, ...m }) => m), at: p.at || at, got: at, decided: 0, flag, ai: t.ai || '', ok: [], okAt: {}, wait, shown: {}, saved: {}, hidden: {}, seen: {}, from: {} };
        give(x, ok, at); D.posts.push(x); added++; c.last = at; if (progress) progress.added++;
      }
      c.tries = tries; c.error = ''; c.fails = 0; c.next = 0;
    } catch (e) {
      c.error = e.user || e.status ? e.message : e.code === 'ENOSPC' ? 'This computer is out of space.' : 'Couldn’t read this source.'; c.net = !!e.net;
      if (!e.user && !e.status) console.error(e);
      // Leave a source that keeps failing alone for longer each time, up to a day.
      c.fails = (c.fails || 0) + 1; c.next = now() + Math.max((e.retryAfter || 0) * 1000, Math.min(DAY, D.settings.hours * 36e5 * 2 ** (c.fails - 1)));
    } finally {
      c.pulled = now(); c.added = (c.added || 0) + added;
      D.seenKeys = D.seenKeys.slice(-30000); D.seenFiles = D.seenFiles.slice(-30000); D.prints = D.prints.slice(-4000);
      store.save();
    }
    return added;
  }
  // Checks every source, or just one. `auto` is the timer, which skips sources that need a rest.
  async function pull(only, { auto = false } = {}) {
    if (pulling) return pulling;
    pulling = (async () => {
      let added = 0;
      const list = D.creators.filter(c => (!only || c.id === only) && c.trust !== 'paused' && !(c.adult && noAdult()) && ids(c.people).length && !(auto && c.next > now()));
      progress = { done: 0, total: list.length, added: 0, now: [] };
      try {
        await pool(list, 3, async c => {
          progress.now.push(c.name);
          added += await pullCreator(c);
          progress.now.splice(progress.now.indexOf(c.name), 1); progress.done++;
        });
        const bad = list.filter(c => c.error);
        lastResult = { added, problems: bad.length, at: now(), ...(list.length > 1 && bad.length === list.length && bad.every(c => c.net) && { error: 'Couldn’t reach any site. Check this computer’s internet connection.' }) };
      } finally { if (!only) D.lastPull = now(); tidy(); store.save(); pulling = null; progress = null; }
      return lastResult;
    })();
    return pulling;
  }

  // ---- what one person sees ----
  // ---- profiles ----
  // A profile is a smaller feed inside someone's feed: a name and the sources in it, like "Cats" or
  // "Work break". It only ever shows posts they already get, so it can't be used to skip a review.
  const gets = p => D.creators.filter(c => c.people.includes(p.id) && !p.muted.includes(c.id));
  const profilesOf = (p, have = gets(p)) => p.profiles.map(q => ({ id: q.id, name: q.name, src: q.src.filter(id => have.some(c => c.id === id)), sent: q.sent, order: q.order }));
  const inProfile = (q, x, p) => q.src.includes(x.creator) || (q.sent && (!x.creator || !!x.from[p.id]));
  function saveProfile(p, { id, name, src, sent, order }, allowed) {
    const old = id ? p.profiles.find(q => q.id === String(id)) || fail('That profile was removed.', 404) : null;
    if (!old && p.profiles.length >= MOST_PROFILES) fail(`That’s ${MOST_PROFILES} profiles already. Remove one first.`);
    name = String(name ?? old?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 24); if (!name) fail('Give the profile a name.');
    if (p.profiles.some(q => q !== old && q.name.toLowerCase() === name.toLowerCase())) fail(`There’s already a profile called ${name}.`);
    // What it had that isn't on offer right now, like a source they hid, stays for when it's back.
    const list = src === undefined ? old?.src || [] : uniq([...[].concat(src).map(String).filter(c => allowed.has(c)), ...(old?.src || []).filter(c => !allowed.has(c) && D.creators.some(y => y.id === c))]);
    const q = { id: old?.id || store.id(), name, src: list, sent: sent === undefined ? !!old?.sent : !!sent, order: order === undefined ? old?.order || '' : ORDERS.includes(order) ? order : '' };
    if (!q.src.length && !q.sent) fail('Pick at least one source.');
    old ? Object.assign(old, q) : p.profiles.push(q);
    return q;
  }
  function changeProfiles(p, b, allowed) {
    const id = String(b.id || '');
    if (b.del) { p.profiles = p.profiles.filter(q => q.id !== id); if (!p.profiles.length) p.prefs.all = true; return {}; }
    if (b.to !== undefined) { const i = p.profiles.findIndex(q => q.id === id); if (i < 0) fail('That profile was removed.', 404); const [q] = p.profiles.splice(i, 1); p.profiles.splice(clamp(b.to, 0, p.profiles.length, i), 0, q); return {}; }
    if (b.all !== undefined) { if (!b.all && !p.profiles.length) fail('Make a profile first.'); p.prefs.all = !!b.all; return {}; }
    const q = saveProfile(p, b, allowed); return { id: q.id, name: q.name };
  }
  // Puts one source in exactly these profiles, and makes sure the people they belong to get it.
  function placeIn(c, list) {
    const want = new Set([].concat(list || []).map(String)), more = [];
    for (const p of D.people) for (const q of p.profiles) {
      const has = q.src.includes(c.id);
      if (want.has(q.id)) { if (!has) q.src.push(c.id); if (!c.people.includes(p.id)) more.push(p.id); } else if (has) q.src = q.src.filter(s => s !== c.id);
    }
    if (more.length) actions.creator_set({ id: c.id, people: uniq([...c.people, ...more]) });
  }

  const cap = p => p.mode === 'curated' ? p.pack : p.prefs.limit;
  // Turning adult posts off hides the ones already here too, saved or not. They're back when it's on again.
  const fits = (x, p) => x.ok.includes(p.id) && !(x.nsfw && noAdult()) && !x.hidden?.[p.id] && (p.prefs.videos || x.imgs.some(i => i.kind !== 'video'));
  // A limited feed gets its daily batch handed out the first time it's asked for that day. Things people
  // sent them come first. A curated feed goes in the order you approved, others get the newest.
  function handOut(p) {
    const n = cap(p); if (!n) return;
    const t = dayOf(now()), mine = D.posts.filter(x => fits(x, p)), have = mine.filter(x => x.shown[p.id] === t).length;
    const ready = mine.filter(x => !x.shown[p.id]).sort((a, b) => p.mode === 'curated' ? when(a, p) - when(b, p) : when(b, p) - when(a, p));
    const next = [...ready.filter(x => x.from[p.id]), ...takeTurns(ready.filter(x => !x.from[p.id]), x => x.creator)].slice(0, Math.max(0, n - have));
    next.forEach(x => { x.shown[p.id] = t; });
    if (next.length) store.save();
  }
  function itemsFor(p) {
    const keep = dayOf(now() - (p.keep - 1) * DAY), limited = cap(p);
    return D.posts.filter(x => fits(x, p) && (!limited || x.shown[p.id])).map(x => ({ x, day: x.shown[p.id] || dayOf(when(x, p)) }))
      .filter(({ x, day }) => day >= keep || x.saved[p.id]).sort((a, b) => limited ? b.day.localeCompare(a.day) || when(a.x, p) - when(b.x, p) : when(b.x, p) - when(a.x, p));
  }
  const mediaOut = (x, all = true) => x.imgs.filter(i => all || i.kind !== 'video').map(i => ({ src: '/img/' + i.file, kind: i.kind || 'image', w: i.w, h: i.h, loop: i.loop, alt: i.alt || 'Picture from ' + x.who }));
  const shape = ({ x, day }, p) => ({
    id: x.id, day, at: when(x, p), posted: x.at, saved: !!x.saved[p.id], savedAt: +x.saved[p.id] || 0, seen: !!x.seen[p.id], score: x.score || 0, nsfw: !!x.nsfw, from: x.from[p.id] || '', note: x.notes?.[p.id] || '',
    who: p.prefs.source ? x.who : '', author: p.prefs.source ? x.author : '', text: p.prefs.captions ? tidyText(x.text) : '',
    link: p.prefs.links ? x.link : '', src: x.creator, kind: x.imgs.some(i => i.kind === 'video') ? 'video' : x.imgs.some(i => /\.gif$/.test(i.file)) ? 'gif' : 'image', media: mediaOut(x, p.prefs.videos),
  });
  function feed(token) {
    const p = byToken(token), today = dayOf(now()), { quiet, ...prefs } = p.prefs, opens = quietNow(quiet, now());
    if (opens) return { name: p.name, mode: p.mode, today, prefs, closed: opens, items: [], sources: [], friends: [], profiles: [] };
    handOut(p);
    const items = itemsFor(p).map(i => shape(i, p)), have = gets(p);
    const sources = uniq(items.map(i => i.src)).map(id => ({ id, name: D.creators.find(c => c.id === id)?.name || 'Sent to you' }));
    return { name: p.name, mode: p.mode, today, prefs, items, sources, profiles: profilesOf(p, have), follows: prefs.profiles ? have.map(c => ({ id: c.id, name: c.name, kind: source.KINDS?.[c.type] || '' })) : [], friends: prefs.send ? D.people.filter(o => o !== p).map(o => ({ id: o.id, name: o.name })) : [], left: cap(p) ? Math.max(0, cap(p) - items.filter(i => i.day === today).length) : null };
  }
  function viewer(token, action, b = {}) {
    const p = byToken(token);
    const mine = () => { const x = post(String(b.id)); if (!x.ok.includes(p.id)) fail('That post isn’t in this feed.', 404); return x; };
    if (action === 'seen') {
      const list = new Set([].concat(b.ids || []).slice(0, 5000).map(String));
      for (const x of D.posts) if (list.has(x.id) && x.ok.includes(p.id)) x.seen[p.id] = true;
    } else if (action === 'heart') {
      if (!p.prefs.save) fail('Saving is turned off for this feed.');
      mine().saved[p.id] = b.on ? now() : 0;
    } else if (action === 'hide') {
      if (!p.prefs.hide) fail('Hiding is turned off for this feed.');
      const x = mine(); x.hidden[p.id] = !b.undo;
      if (b.source && x.creator) {
        p.muted = b.undo ? p.muted.filter(c => c !== x.creator) : uniq([...p.muted, x.creator]);
        // Everything already here from that source goes too, except what they saved. Undo brings back the same ones.
        for (const y of D.posts) if (y.creator === x.creator && y !== x && y.ok.includes(p.id) && !y.saved[p.id]) { if (b.undo) { if (y.hidden[p.id] === x.id) y.hidden[p.id] = false; } else if (!y.hidden[p.id]) y.hidden[p.id] = x.id; }
      }
    } else if (action === 'ask') {
      if (!p.prefs.ask) fail('Asking is turned off for this feed.');
      const what = String(b.what || '').trim().slice(0, 100); if (!what) fail('Say what you’d like added.');
      if (D.asks.filter(a => a.person === p.id).length >= 20) fail('You have a lot of requests waiting already.');
      D.asks.push({ id: store.id(), person: p.id, what, at: now() });
    } else if (action === 'profile') {
      if (!p.prefs.profiles) fail('Changing profiles is turned off for this feed.');
      const r = changeProfiles(p, b, new Set(gets(p).map(c => c.id))); store.save(); return r;
    } else if (action === 'send') {
      if (!p.prefs.send) fail('Sending is turned off for this feed.');
      const x = mine(), to = person(String(b.to)); if (to === p) fail('That’s you.');
      if (x.ok.includes(to.id)) return { already: true, name: to.name };
      if (x.wait.includes(to.id) && x.from[to.id]) return { already: true, waiting: true, name: to.name };
      x.from[to.id] = p.name;
      const note = String(b.note || '').replace(/\s+/g, ' ').trim().slice(0, 100); if (note) (x.notes ||= {})[to.id] = note;
      // A curated feed stays curated: what others send there waits for your OK too.
      const held = to.mode === 'curated' || (x.nsfw && !to.prefs.adult);
      if (held) { x.wait = uniq([...x.wait, to.id]); x.got = Math.max(x.got, now() - DAY); } else give(x, [to.id]);
      store.save(); return { name: to.name, waiting: held };
    } else fail('Unknown action.', 404);
    store.save(); return {};
  }
  // The files behind someone's saved memes, to download them all together.
  function savedFiles(token) {
    const p = byToken(token); if (!p.prefs.save || !p.prefs.links) fail('Downloading is turned off for this feed.', 403);
    return { name: p.name, files: itemsFor(p).filter(i => i.x.saved[p.id]).flatMap(({ x }) => x.imgs.map((i, n) => ({ path: store.imagePath(i.file), at: x.saved[p.id] > 1 ? x.saved[p.id] : when(x, p), name: `${(tidyText(x.text).split('\n')[0] || i.alt || x.who).replace(/[^\p{L}\p{N} _-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'meme'}-${x.id}${n ? '-' + (n + 1) : ''}${i.file.slice(i.file.lastIndexOf('.'))}` }))) };
  }

  // ---- clearing out ----
  const size = x => x.imgs.reduce((m, i) => m + (i.bytes || 0), 0);
  const used = () => D.posts.reduce((n, x) => n + size(x), 0);
  function removePosts(gone) {
    if (!gone.size) return;
    D.posts = D.posts.filter(x => !gone.has(x));
    const still = new Set(D.posts.flatMap(x => x.imgs.map(i => i.file)));
    for (const x of gone) for (const i of x.imgs) if (!still.has(i.file)) store.removeImage(i.file);
  }
  function tidy() {
    const keep = Math.max(7, ...D.people.map(p => p.keep)) + 1, t = now(), gone = new Set();
    const kept = x => Object.values(x.saved).some(Boolean);
    const batches = D.people.filter(p => cap(p));
    // Approved for someone whose daily batches haven't got to it yet. It gets a month.
    const queued = x => x.got > t - 30 * DAY && batches.some(p => fits(x, p) && !x.shown[p.id]);
    for (const x of D.posts) {
      if (kept(x)) continue;
      if (x.wait.length) { if (x.got > t - D.settings.waitDays * DAY) continue; x.wait = []; } // nobody reviewed it in time
      const last = Math.max(x.decided || x.got, ...Object.values(x.okAt));
      if (!queued(x) && (last < t - keep * DAY || (!x.ok.length && x.got < t - 2 * DAY))) gone.add(x);
    }
    // Over the storage limit: the oldest go first, saved ones never. Posts still waiting for review go last.
    let total = D.posts.reduce((n, x) => n + (gone.has(x) ? 0 : size(x)), 0);
    if (total > D.settings.cap * 1e6) for (const x of D.posts.filter(x => !gone.has(x) && !kept(x)).sort((a, b) => !!a.wait.length - !!b.wait.length || a.got - b.got)) { if (total <= D.settings.cap * 1e6) break; total -= size(x); gone.add(x); }
    removePosts(gone);
  }

  // ---- what the manager sees and does ----
  const matching = ({ src = '', q = '' } = {}) => { const s = q.trim().toLowerCase(); return D.posts.filter(x => x.wait.length && (!src || x.creator === src) && (!s || (x.text + ' ' + x.who + ' ' + x.author).toLowerCase().includes(s))).sort((a, b) => a.got - b.got); };
  function state(base = '', filter = {}) {
    const t = dayOf(now()), waits = {}, S = D.settings;
    let waiting = 0; for (const x of D.posts) if (x.wait.length) { waiting++; waits[x.creator] = (waits[x.creator] || 0) + 1; }
    const list = matching(filter), stats = {};
    const count = o => Object.values(o || {}).filter(Boolean).length;
    for (const x of D.posts) { const s = stats[x.creator] ||= { shared: 0, hearts: 0, hides: 0 }; if (x.ok.length) s.shared++; s.hearts += count(x.saved); s.hides += Object.values(x.hidden).filter(v => v === true).length; }
    const adding = [...busy.keys()].map(id => D.creators.find(c => c.id === id)?.name).filter(Boolean);
    return {
      settings: { ...S }, limits: LIMITS, used: used(), lastPull: D.lastPull, nextPull: D.lastPull + S.hours * 36e5, pulling: !!pulling || busy.size > 0, progress: progress || (busy.size ? { done: 0, total: 0, added: 0, now: adding } : null), lastResult, presets: PRESETS, lightWords: LIGHT_WORDS,
      people: D.people.map(p => {
        const items = itemsFor(p), ready = D.posts.filter(x => fits(x, p) && !x.shown[p.id]).length;
        return { id: p.id, name: p.name, mode: p.mode, pack: p.pack, keep: p.keep, prefs: p.prefs, profiles: p.profiles.map(q => ({ ...q, count: items.filter(i => inProfile(q, i.x, p)).length })), muted: p.muted.map(id => ({ id, name: D.creators.find(c => c.id === id)?.name || 'A removed source' })), link: base + '/f/' + p.token,
          today: items.filter(i => i.day === t).length, ready, count: items.length, unseen: items.filter(i => !i.x.seen[p.id]).length, saved: items.filter(i => i.x.saved[p.id]).length,
          items: items.slice(0, 12).map(i => ({ id: i.x.id, who: i.x.from[p.id] ? 'From ' + i.x.from[p.id] : i.x.who, saved: !!i.x.saved[p.id], media: mediaOut(i.x).slice(0, 1) })) };
      }),
      creators: D.creators.map(({ tries, ...c }) => ({ ...c, ...(stats[c.id] || { shared: 0, hearts: 0, hides: 0 }), waiting: waits[c.id] || 0, sorts: traits(c).sorts, likes: !!traits(c).likes })),
      waits, waiting, matching: list.length,
      pending: list.slice(0, 60).map(x => ({ id: x.id, src: x.creator, who: x.who, author: x.author, text: tidyText(x.text), flag: x.flag, link: x.link, wait: x.wait, from: x.from, notes: x.notes || {}, score: x.score, ai: x.ai || '', media: mediaOut(x) })),
      asks: D.asks.map(a => ({ ...a, name: D.people.find(p => p.id === a.person)?.name || 'Someone' })),
      kinds: source.KINDS || {}, help: source.HELP || [], topics: Object.fromEntries(Object.entries(source.TOPICS || {}).filter(([k]) => k !== 'adult' || !noAdult())), suggested: (source.SUGGESTED || []).filter(x => !x.adult || !noAdult()),
    };
  }
  function decide(x, ok, people) {
    const who = ok ? ids(people).filter(p => x.wait.includes(p)) : [];
    if (ok && !who.length) fail('Pick at least one person first.');
    remember(x); give(x, who); x.wait = []; x.decided ||= now();
    return who;
  }
  const newSource = (pr, people, more = {}) => ({ id: store.id(), type: pr.type, ref: pr.ref, name: String(pr.name || pr.handle).slice(0, 80), handle: pr.handle || '', url: /^https:\/\//.test(pr.url) ? pr.url : '', trust: 'review', people, adult: !!pr.adult, sort: 'hot', minScore: 0, perCheck: 0, pulled: 0, added: 0, error: '', warn: pr.warn || '', tries: {}, fails: 0, next: 0, ...more });
  const lookUp = input => source.profile(input).catch(e => fail(e.user ? e.message : 'That didn’t work. Check the link and try again.', e.net ? 503 : 400)).then(pr => banned({ nsfw: pr.adult, text: `${pr.name} ${pr.handle || ''}`, media: [] }) ? fail('Zom’s Feed doesn’t follow that one.') : pr);
  const already = pr => D.creators.find(c => c.type === pr.type && c.ref === pr.ref);
  const actions = {
    review({ id, ok, people }) { return { names: decide(post(String(id)), ok, people).map(id => person(id).name) }; },
    // Several at once: a list of ids, or everything that matches the review filter.
    review_many({ ids: list, all, ok, people }) {
      const posts = all ? matching(all) : (list || []).map(id => D.posts.find(p => p.id === String(id))).filter(x => x?.wait.length), done = [];
      for (const x of posts) { const who = ok ? ids(people || x.wait).filter(p => x.wait.includes(p)) : []; if (ok && !who.length) continue; decide(x, ok, who); done.push(x.id); }
      return { count: done.length, ids: done };
    },
    undo({ id }) {
      const list = [].concat(id).map(String); let n = 0;
      for (const one of list) { const before = undo.get(one); if (!before) continue; const i = D.posts.findIndex(x => x.id === one); if (i >= 0) { D.posts[i] = before; n++; } undo.delete(one); }
      if (!n) fail('Nothing to undo.');
    },
    takeback({ id, person: pid }) { const x = post(String(id)); remember(x); x.ok = x.ok.filter(p => p !== pid); delete x.okAt[pid]; delete x.shown[pid]; },

    // ---- sources ----
    async find({ q }) {
      if (!source.find) return { found: [], more: [] };
      const r = await source.find(q, { adult: !noAdult() }).catch(e => fail(e.message)), found = r.found.filter(f => !f.adult || !noAdult());
      return { ...r, found, hidden: r.found.length - found.length };
    },
    // Shows what a source is like before following it. The pictures only live in memory, for a few minutes.
    async preview({ input }) {
      const pr = await lookUp(input), c = newSource(pr, []);
      if (pr.adult && noAdult()) return { off: true, name: pr.name, handle: pr.handle };
      const list = mark(c, await source.posts(c, { sort: 'hot', fresh: () => true }).catch(e => fail(e.user ? e.message : 'Couldn’t read this source.'))).filter(p => !banned(p));
      const good = (traits(c).ranked ? list : [...list].reverse()).filter(p => !(p.nsfw && noAdult()));
      const pick = good.filter(p => p.media[0].kind === 'image').slice(0, 9), items = [];
      await pool(pick, 5, async p => {
        const m = p.media[0], g = await source.download(m.backup || m.url, { kind: 'image', local: c.type === 'folder' }).catch(() => null); if (!g?.buf) return;
        const id = crypto.randomBytes(12).toString('hex'); peeks.set(id, { ...g, until: now() + 10 * 6e4 }); items.push({ n: pick.indexOf(p), src: '/peek/' + id, text: tidyText(p.text), nsfw: p.nsfw });
      });
      for (const [k, v] of peeks) if (v.until < now() || peeks.size > 120) peeks.delete(k);
      const dated = list.filter(p => p.at), week = dated.filter(p => p.at > now() - 7 * DAY).length;
      return { name: pr.name, handle: pr.handle, url: pr.url, warn: pr.warn, kind: source.KINDS?.[pr.type] || pr.type, following: already(pr)?.name || '', count: list.length, videos: list.filter(p => p.media[0].kind === 'video').length, hidden: list.length - good.length, week: traits(c).ageless || !dated.length ? null : week, items: items.sort((a, b) => a.n - b.n) };
    },
    async creator_add({ input, handle, people, trust, background, profiles }) {
      const pr = await lookUp(input ?? handle), dup = already(pr);
      if (dup) fail(`You already follow ${dup.name}.`);
      if (pr.adult && noAdult()) fail(`${pr.name} is 18+, and adult posts are turned off. You can turn them on in Settings.`);
      const c = newSource(pr, people ? ids(people) : D.people.map(p => p.id), trust === 'auto' ? { trust } : {});
      D.creators.push(c); if (profiles) placeIn(c, profiles); store.save();
      if (!c.people.length) return { name: c.name, id: c.id, added: 0, nobody: true };
      const run = pullCreator(c).then(n => { lastResult = { added: n, problems: c.error ? 1 : 0, at: now(), name: c.name }; return n; });
      if (background) { run.catch(() => {}); return { name: c.name, id: c.id, started: true }; }
      return { name: c.name, id: c.id, added: await run.catch(() => 0), error: c.error };
    },
    // Follows several at once: a starter pack, or a list of feeds from a feed reader.
    async creator_add_many({ inputs, people }) {
      const list = uniq([].concat(inputs || []).map(s => String(s).trim()).filter(Boolean)).slice(0, 100), added = [], skipped = [], made = {};
      await pool(list, 4, async input => { try { const c = await actions.creator_add({ input, people, background: true }); added.push(c.name); made[input] = c.id; } catch (e) { skipped.push(`${input}: ${e.message}`); } });
      return { added, skipped, made };
    },
    async opml({ text }) {
      const urls = uniq([...String(text || '').matchAll(/<outline\b[^>]*?\bxmlUrl\s*=\s*("([^"]*)"|'([^']*)')/gi)].map(m => (m[2] ?? m[3]).replace(/&amp;/g, '&').trim()).filter(u => /^https?:\/\//i.test(u)));
      if (!urls.length) fail('No website feeds found in that file.');
      if (urls.length > 100) fail('That file has more than 100 feeds. Split it up and add them in parts.');
      return actions.creator_add_many({ inputs: urls });
    },
    creator_set({ id, trust, people, sort, minScore, perCheck, name, profiles }) {
      const c = creator(String(id));
      if (trust) c.trust = ['review', 'auto', 'paused'].includes(trust) ? trust : fail('Unknown setting.');
      if (sort) c.sort = Object.keys(traits(c).sorts || { hot: 1, top: 1, new: 1 }).includes(sort) ? sort : 'hot';
      if (minScore !== undefined) c.minScore = clamp(minScore, 0, 1e6, 0);
      if (perCheck !== undefined) c.perCheck = clamp(perCheck, 0, 50, 0);
      if (name !== undefined && String(name).trim()) { c.name = String(name).trim().slice(0, 80); D.posts.forEach(x => { if (x.creator === c.id) x.who = c.name; }); }
      if (people) {
        const had = c.people; c.people = ids(people);
        // Someone new gets the posts that are still around, under the usual rules.
        const fresh = c.people.filter(p => !had.includes(p));
        for (const x of D.posts) if (x.creator === c.id) { x.wait = x.wait.filter(p => c.people.includes(p) || x.from[p]); offer(c, x, fresh); }
        if (fresh.length && !c.pulled) pullCreator(c).catch(() => {});
      }
      if (profiles) placeIn(c, profiles);
    },
    creator_del({ id }) {
      const c = creator(String(id)); D.creators = D.creators.filter(x => x !== c);
      for (const x of D.posts) if (x.creator === c.id) x.wait = x.wait.filter(p => x.from[p]);
      D.people.forEach(p => { p.muted = p.muted.filter(m => m !== c.id); for (const q of p.profiles) q.src = q.src.filter(s => s !== c.id); });
      return { id: c.id };
    },

    // ---- people ----
    person_add({ name, mode, preset }) {
      name = String(name || '').trim().slice(0, 30); if (!name) fail('Give them a name.');
      const pr = PRESETS[preset];
      const p = { id: store.id(), name, mode: pr?.mode || (mode === 'open' ? 'open' : 'curated'), pack: pr?.pack || 5, keep: pr?.keep || 5, token: store.token(), at: now(), muted: [], profiles: [], prefs: { ...DEFAULT_PREFS, ...(pr?.prefs || {}) } };
      D.people.push(p);
      // They get every source, and what's already here, so their feed isn't empty on day one.
      for (const c of D.creators) { c.people.push(p.id); if (!c.pulled) pullCreator(c).catch(() => {}); }
      const by = new Map(D.creators.map(c => [c.id, c]));
      for (const x of D.posts) { const c = by.get(x.creator); if (c && x.got > now() - p.keep * DAY) offer(c, x, [p.id]); }
      return { name, id: p.id };
    },
    person_set({ id, mode, pack, keep, relink, name, prefs, preset, unmute }) {
      const p = person(String(id));
      if (name !== undefined && String(name).trim()) p.name = String(name).trim().slice(0, 30);
      if (pack !== undefined) p.pack = clamp(pack, 1, 200, 5);
      if (keep !== undefined) p.keep = clamp(keep, 1, 60, 5);
      if (relink) p.token = store.token();
      if (unmute) { p.muted = p.muted.filter(m => m !== unmute); for (const x of D.posts) if (x.creator === unmute && typeof x.hidden[p.id] === 'string') x.hidden[p.id] = false; }
      const pr = PRESETS[preset];
      if (pr) { p.pack = pr.pack; p.keep = pr.keep; p.prefs = { ...DEFAULT_PREFS, ...pr.prefs }; mode = pr.mode; }
      if (prefs) for (const [k, v] of Object.entries(prefs)) {
        if (!(k in DEFAULT_PREFS)) continue;
        const d = DEFAULT_PREFS[k];
        p.prefs[k] = typeof d === 'boolean' ? !!v : typeof d === 'number' ? clamp(v, 0, k === 'autoplay' ? 120 : 500, d)
          : k === 'order' ? (ORDERS.includes(v) ? v : d)
          : k === 'quiet' ? (v === '' || QUIET.test(v) ? v : fail('Quiet hours look like 21:00-07:00.')) : d;
      }
      if (!p.profiles.length) p.prefs.all = true;
      if (mode && mode !== p.mode) {
        p.mode = mode === 'open' ? 'open' : 'curated';
        for (const x of D.posts) {
          if (p.mode === 'open' && x.wait.includes(p.id) && !x.nsfw) give(x, [p.id]);
          // Going curated: what they've already seen or saved stays, the rest waits for your OK.
          if (p.mode === 'curated' && x.ok.includes(p.id) && !x.shown[p.id]) {
            if (x.seen[p.id] || x.saved[p.id]) x.shown[p.id] = dayOf(when(x, p));
            else { x.ok = x.ok.filter(k => k !== p.id); delete x.okAt[p.id]; x.wait.push(p.id); }
          }
        }
      }
    },
    // From here a profile can also use sources the person doesn't get yet. Then they get those too.
    profile({ person: pid, ...b }) {
      const p = person(String(pid)), r = changeProfiles(p, b, new Set(D.creators.map(c => c.id))), q = p.profiles.find(q => q.id === r.id);
      if (q && b.src) for (const c of D.creators) if (q.src.includes(c.id)) {
        if (p.muted.includes(c.id)) actions.person_set({ id: p.id, unmute: c.id });
        if (!c.people.includes(p.id)) actions.creator_set({ id: c.id, people: [...c.people, p.id] });
      }
      return r;
    },
    person_del({ id }) {
      const p = person(String(id));
      D.people = D.people.filter(x => x !== p);
      D.creators.forEach(c => { c.people = c.people.filter(k => k !== p.id); });
      D.posts.forEach(x => { x.ok = x.ok.filter(k => k !== p.id); x.wait = x.wait.filter(k => k !== p.id); for (const k of ['okAt', 'saved', 'shown', 'hidden', 'seen', 'from', 'notes']) delete x[k]?.[p.id]; });
      D.asks = D.asks.filter(a => a.person !== p.id);
    },
    ask_del({ id }) { D.asks = D.asks.filter(a => a.id !== String(id)); },
    // The very first visit: makes the first feed and follows a few things to fill it.
    async start({ name, preset, inputs, profiles }) {
      if (D.people.length) fail('Zom’s Feed is already set up.');
      const p = actions.person_add({ name: name || 'You', preset: PRESETS[preset] ? preset : 'me' });
      const r = await actions.creator_add_many({ inputs }), who = D.people.find(x => x.id === p.id);
      // One profile for each thing they picked, if they'd like that.
      for (const q of who ? [].concat(profiles || []).slice(0, MOST_PROFILES) : []) { const src = [].concat(q?.inputs || []).map(i => r.made[i]).filter(Boolean); if (src.length) try { saveProfile(who, { name: q.name, src }, new Set(src)); } catch {} }
      return { ...p, link: '/f/' + who?.token, ...r };
    },

    settings(b) {
      const s = D.settings;
      // Check the addresses first, so a typo there doesn't leave half the rules saved.
      const bridges = b.bridges !== undefined && cleanBridges(b.bridges), ai = b.ai !== undefined && cleanAI({ ...s.ai, ...b.ai });
      if (bridges) s.bridges = bridges; if (ai) s.ai = ai; applyTrust();
      for (const k of ['ads', 'video', 'dedupe', 'noai']) if (b[k] !== undefined) s[k] = !!b[k];
      for (const k of ['words', 'block']) if (b[k] !== undefined) s[k] = String(b[k]).slice(0, 4000);
      if (b.nsfw !== undefined) s.nsfw = ['drop', 'hold', 'mark'].includes(b.nsfw) ? b.nsfw : 'drop';
      for (const [k, [lo, hi]] of Object.entries(LIMITS)) if (b[k] !== undefined) s[k] = clamp(b[k], lo, hi, DEFAULT_SETTINGS[k]);
      tidy();
    },
    // Checks that your AI server answers and has the model you picked.
    async ai_test(b) {
      const cfg = cleanAI({ ...D.settings.ai, ...b });
      if (!cfg.url) fail('Add your AI server’s address first, like http://192.168.1.20:11434');
      source.trust?.([...D.settings.bridges, D.settings.ai.url, cfg.url].filter(Boolean));
      try {
        const have = await AI.models(cfg).catch(e => fail(e.message)), it = AI.pick(have, cfg.model), eyes = have.filter(m => m.sees !== false).map(m => m.name);
        const instead = eyes.length ? `Try one of these: ${eyes.slice(0, 8).join(', ')}.` : 'On that computer, run: ollama pull llava';
        return { models: eyes, found: !!it && it.sees !== false, message: !it ? `The server answered, but it doesn’t have ${cfg.model}. ${instead}` : it.sees === false ? `${cfg.model} can only read text, so it can’t check pictures. ${instead}` : `It works. ${cfg.model} is ready.` };
      } finally { applyTrust(); }
    },
    // A backup holds the setup (people, their links, sources and rules), not the pictures.
    restore({ backup }) {
      const no = () => fail('That file isn’t a Zom’s Feed backup.');
      const b = typeof backup === 'string' ? (() => { try { return JSON.parse(backup); } catch { no(); } })() : backup;
      if (b?.app !== 'zoms-feed' || !Array.isArray(b.people) || !Array.isArray(b.creators)) no();
      const { adsSkipped, blockedCount, repeats, aiChecked, aiHeld } = D.settings, S = { ...DEFAULT_SETTINGS };
      for (const k of Object.keys(S)) if (typeof b.settings?.[k] === typeof S[k]) S[k] = b.settings[k];
      D.settings = { ...S, adsSkipped, blockedCount, repeats, aiChecked, aiHeld };
      D.people = b.people.filter(p => p?.id && p.name && /^[\w-]{10,}$/.test(p.token || '')).map(p => ({ id: String(p.id), name: String(p.name).slice(0, 30), mode: p.mode === 'open' ? 'open' : 'curated', pack: clamp(p.pack, 1, 200, 5), keep: clamp(p.keep, 1, 60, 5), token: p.token, at: p.at || now(), muted: Array.isArray(p.muted) ? p.muted.map(String) : [], profiles: p.profiles, prefs: p.prefs }));
      D.creators = b.creators.filter(c => c?.id && typeof c.type === 'string' && typeof c.ref === 'string').map(c => ({ ...newSource(c, []), id: String(c.id), people: (c.people || []).map(String), trust: ['review', 'auto', 'paused'].includes(c.trust) ? c.trust : 'review', sort: String(c.sort || 'hot'), minScore: clamp(c.minScore, 0, 1e6, 0), perCheck: clamp(c.perCheck, 0, 50, 0) }));
      D.asks = (Array.isArray(b.asks) ? b.asks : []).filter(a => a?.id && a.what).map(a => ({ id: String(a.id), person: String(a.person), what: String(a.what).slice(0, 100), at: +a.at || now() }));
      migrate(D);
      D.seq = Math.max(D.seq, ...[...D.people, ...D.people.flatMap(p => p.profiles), ...D.creators, ...D.asks].map(x => parseInt(x.id) || 0));
      const known = new Set(D.people.map(p => p.id));
      D.posts.forEach(x => { x.ok = x.ok.filter(k => known.has(k)); x.wait = x.wait.filter(k => known.has(k)); });
      applyTrust();
      return { people: D.people.length, sources: D.creators.length };
    },
    // Your own pictures: a file from your device, or a link to a picture, a video or a page with one.
    upload({ data, people, text }) {
      const buf = Buffer.from(String(data || ''), 'base64');
      if (buf.length > 60e6) fail('That file is too big. The limit is 60 MB.');
      const kind = source.sniff?.(buf) || fail('That file isn’t a picture or video Zom’s Feed can show.');
      return sendOwn({ buf, ...kind }, people, text);
    },
    async send_link({ url, people, text }) {
      if (!ids(people).length) fail('Pick at least one person first.');
      const g = await (source.fromLink || (() => fail('Links don’t work here.')))(String(url || '').trim(), { video: D.settings.videoMax * 1e6 }).catch(e => fail(e.message));
      return sendOwn(g, people, text || g.text);
    },
  };
  function sendOwn({ buf, ext, kind, link = '' }, people, text = '') {
    const who = ids(people); if (!who.length) fail('Pick at least one person first.');
    const hash = sha(buf, 20), file = `${hash}.${ext}`, t = now(), { w, h } = look(buf, ext);
    const x = { id: store.id(), key: 'upload-' + hash, creator: '', who: 'Sent by you', author: '', text: String(text || '').trim().slice(0, 500), link, labels: [], nsfw: false, score: 0, imgs: [{ file, hash, kind, w, h, alt: kind === 'video' ? 'Video sent by you' : 'Picture sent by you', loop: false, bytes: store.writeImage(file, buf) }], at: t, got: t, decided: t, flag: '', ok: [], okAt: {}, wait: [], shown: {}, saved: {}, hidden: {}, seen: {}, from: {} };
    give(x, who, t); D.posts.push(x);
    return { id: x.id };
  }
  async function act(name, body = {}) {
    if (name === 'pull') {
      const run = pull(body.id ? String(body.id) : undefined);
      if (body.background) { run.catch(() => {}); return { started: true }; }
      return run;
    }
    const fn = Object.hasOwn(actions, name) ? actions[name] : fail('Unknown action.', 404);
    const r = await fn(body && typeof body === 'object' ? body : {});
    store.save();
    return r || {};
  }
  const nameFor = token => byToken(token).name;
  const backup = () => ({ app: 'zoms-feed', made: new Date(now()).toISOString(), settings: D.settings, people: D.people, creators: D.creators.map(({ pulled, error, aiError, added, tries, fails, next, net, ...c }) => c), asks: D.asks });
  const peek = id => { const p = peeks.get(id); return p && p.until > now() ? p : null; };
  return { state, act, feed, viewer, savedFiles, nameFor, backup, peek, pull, tidy, route, flagFor, get pulling() { return !!pulling; } };
}

// Feed bridges you run yourself, one address per line. Only their exact origins are trusted.
export function cleanBridges(v) {
  const out = [];
  for (const x of (Array.isArray(v) ? v : String(v || '').split(/[\s,]+/)).map(x => String(x).trim()).filter(Boolean).slice(0, 10)) {
    let u; try { u = new URL(x); } catch { fail(`“${x.slice(0, 60)}” isn’t a web address. Bridges look like http://192.168.1.20:1200`); }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) fail('Bridges need a plain http or https address, with no name or password in it.');
    out.push(u.href.replace(/\/+$/, ''));
  }
  return uniq(out);
}
export function cleanAI(a = {}) {
  let url = String(a.url || '').trim().replace(/\/+$/, '');
  if (url) { let u; try { u = new URL(url); } catch { fail('The AI server address should look like http://192.168.1.20:11434'); } if (!/^https?:$/.test(u.protocol) || u.username || u.password) fail('The AI server needs a plain http or https address.'); url = u.origin; }
  return { on: !!a.on && !!url, url, model: String(a.model || 'llava').trim().slice(0, 80) || 'llava', who: a.who === 'all' ? 'all' : 'curated', unchecked: a.unchecked === 'allow' ? 'allow' : 'hold' };
}

// Someone set up before a setting existed gets its starting value. Making profiles goes along with
// the live filter, so a young kid's feed stays as simple as it was.
const fillPrefs = (had = {}) => Object.fromEntries(Object.entries({ ...DEFAULT_PREFS, profiles: had?.filters !== false }).map(([k, d]) => [k, typeof had?.[k] === typeof d ? had[k] : d]));

// Bring data from an older version up to date.
function migrate(D) {
  D.settings = { ...DEFAULT_SETTINGS, ...D.settings };
  try { D.settings.bridges = cleanBridges(D.settings.bridges || []); } catch { D.settings.bridges = []; }
  try { D.settings.ai = cleanAI({ ...DEFAULT_SETTINGS.ai, ...(D.settings.ai || {}) }); } catch { D.settings.ai = { ...DEFAULT_SETTINGS.ai }; }
  D.seenKeys ||= []; D.seenFiles ||= []; D.prints ||= []; delete D.seen;
  const latest = {}; for (const x of D.posts) latest[x.creator] = Math.max(latest[x.creator] || 0, x.got || 0);
  for (const c of D.creators) { if (!c.type) { c.type = 'bluesky'; c.ref = c.did || c.handle; } c.sort ||= 'hot'; c.minScore ||= 0; c.perCheck ||= 0; c.warn ||= ''; c.tries ||= {}; c.fails ||= 0; c.next ||= 0; c.last ||= latest[c.id] || 0; delete c.newest; }
  for (const p of D.people) {
    p.prefs = fillPrefs(p.prefs); p.muted ||= [];
    p.profiles = (Array.isArray(p.profiles) ? p.profiles : []).filter(q => q?.id && q.name).slice(0, MOST_PROFILES).map(q => ({ id: String(q.id), name: String(q.name).trim().slice(0, 24) || 'Profile', src: uniq((Array.isArray(q.src) ? q.src : []).map(String)).filter(id => D.creators.some(c => c.id === id)), sent: !!q.sent, order: ORDERS.includes(q.order) ? q.order : '' }));
    if (!p.profiles.length) p.prefs.all = true;
  }
  for (const x of D.posts) { for (const k of ['okAt', 'hidden', 'seen', 'from', 'shown', 'saved']) x[k] ||= {}; x.imgs.forEach(i => { i.kind ||= 'image'; }); x.nsfw ??= !!x.labels?.length; x.score ||= 0; x.author ||= ''; }
}
