// Bluesky: accounts, custom feeds and lists, through its public API. No sign-in.
import * as net from '../net.mjs';
import { ADULT, cut, enc, name, picture, post, ts, userError, video } from './common.mjs';

const API = 'https://public.api.bsky.app/xrpc/';
const isHandle = s => /^did:(plc|web):[a-z0-9._:-]+$/.test(s) || /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*$/.test(s);
export function bskyActor(input) {
  const s = String(input || '').trim().replace(/^@/, '').toLowerCase();
  if (isHandle(s)) return s;
  throw userError('Zom’s Feed doesn’t know that one. Try a link, name.bsky.social, c/memes@lemmy.world or #cats, or search for a word below.');
}
const didOf = async a => a.startsWith('did:') ? a : (await net.json(API + 'com.atproto.identity.resolveHandle?handle=' + enc(bskyActor(a)))).did;

// Some people ask apps not to show their posts to anyone who isn't signed in. Zom's Feed never signs in, so it leaves them out.
const membersOnly = a => (a?.labels || []).some(l => l.val === '!no-unauthenticated');
function mediaOf(e, did) {
  if (e?.$type?.includes('recordWithMedia')) e = e.media;
  if (e?.images) return e.images.map(im => picture(im.fullsize || im.thumb, { w: im.aspectRatio?.width || 0, h: im.aspectRatio?.height || 0, alt: cut(im.alt, 500), backup: im.thumb }));
  if (e?.cid && e.playlist) return [video(`bluesky-video:${did}/${e.cid}`, { w: e.aspectRatio?.width || 0, h: e.aspectRatio?.height || 0, alt: cut(e.alt, 500) })];
  // GIFs people add from the GIF picker arrive as links.
  const u = e?.external?.uri || ''; let p; try { p = new URL(u); } catch { return []; }
  return /\.gif$/i.test(p.pathname) ? [picture(u, { w: +p.searchParams.get('ww') || 0, h: +p.searchParams.get('hh') || 0, alt: cut(e.external.description || e.external.title, 500).replace(/^Alt: /i, '') })] : [];
}
export function bskyPost(p) {
  const labels = [...(p.labels || []), ...(p.author.labels || [])].map(l => l.val).filter(v => ADULT.has(v));
  return post({
    id: p.uri, at: ts(p.indexedAt), text: p.record?.text, media: mediaOf(p.embed, p.author.did), nsfw: labels.length > 0, labels: [...new Set(labels)],
    link: `https://bsky.app/profile/${p.author.handle}/post/${p.uri.split('/').pop()}`, score: (p.likeCount || 0) + (p.repostCount || 0), author: p.author.displayName || p.author.handle,
    skip: !!p.record?.reply || membersOnly(p.author),
  });
}

// A Bluesky video lives as a plain file on its owner's server. This finds which server that is.
const homes = new Map();
export async function videoAddress(ref) {
  const [did, cid] = ref.split('/');
  if (!isHandle(did) || !/^[a-z0-9]+$/i.test(cid || '')) throw userError('That video has no address.');
  if (!homes.has(did)) {
    const doc = await net.json(did.startsWith('did:web:') ? `https://${did.slice(8)}/.well-known/did.json` : `https://plc.directory/${did}`);
    if (homes.size > 2000) homes.clear();
    homes.set(did, doc.service?.find(s => s.id?.endsWith('#atproto_pds'))?.serviceEndpoint || '');
  }
  const home = homes.get(did); if (!/^https:\/\//.test(home)) throw userError('That video has no address.');
  return `${home.replace(/\/$/, '')}/xrpc/com.atproto.sync.getBlob?did=${enc(did)}&cid=${enc(cid)}`;
}

const adult = v => (v?.labels || []).some(l => ADULT.has(l.val));
export default [
  {
    type: 'bluesky-feed', label: 'Bluesky feed', likes: true, ranked: () => true,
    match: s => { const m = s.match(/^https?:\/\/(?:www\.)?bsky\.app\/profile\/([^/?#]+)\/feed\/([^/?#]+)/i) || s.match(/^at:\/\/([^/]+)\/app\.bsky\.feed\.generator\/([^/]+)$/); return m && `${decodeURIComponent(m[1])}|${name(m[2])}`; },
    async profile(ref) {
      const [a, b] = ref.split('|'), did = await didOf(a), uri = `at://${did}/app.bsky.feed.generator/${b}`;
      const g = (await net.json(API + 'app.bsky.feed.getFeedGenerator?feed=' + enc(uri))).view;
      return { ref: uri, name: g?.displayName || b, handle: `by @${g?.creator?.handle || a}`, url: `https://bsky.app/profile/${did}/feed/${b}`, adult: adult(g) || adult(g?.creator), warn: adult(g) || adult(g?.creator) ? 'Bluesky marks this feed as adult.' : '' };
    },
    posts: async ref => (await net.json(`${API}app.bsky.feed.getFeed?feed=${enc(ref)}&limit=100`)).feed.map(f => bskyPost(f.post)),
    racy: true,
    async find(q) {
      const r = await net.json(`${API}app.bsky.unspecced.getPopularFeedGenerators?query=${enc(q)}&limit=8`);
      return r.feeds.map(g => ({ input: g.uri, name: g.displayName, where: 'Bluesky feed', note: cut(g.description, 140), size: g.likeCount || 0, adult: adult(g) || adult(g.creator) || /\b(nsfw|18\+|porn|adult)\b/i.test(g.displayName + ' ' + (g.description || '')) }));
    },
  },
  {
    type: 'bluesky-list', label: 'Bluesky list', likes: true,
    match: s => {
      let m = s.match(/^https?:\/\/(?:www\.)?bsky\.app\/profile\/([^/?#]+)\/lists\/([^/?#]+)/i); if (m) return `${decodeURIComponent(m[1])}|${name(m[2])}`;
      m = s.match(/^https?:\/\/(?:www\.)?bsky\.app\/starter-pack\/([^/?#]+)\/([^/?#]+)/i) || s.match(/^at:\/\/([^/]+)\/app\.bsky\.graph\.starterpack\/([^/]+)$/); return m && `${decodeURIComponent(m[1])}|${name(m[2])}|pack`;
    },
    async profile(ref) {
      const [a, b, pack] = ref.split('|'), did = await didOf(a);
      if (pack) {
        // A starter pack is a list of people with an introduction.
        const s = (await net.json(`${API}app.bsky.graph.getStarterPack?starterPack=${enc(`at://${did}/app.bsky.graph.starterpack/${b}`)}`)).starterPack;
        if (!s?.list?.uri) throw userError('That starter pack has no people in it.');
        return { ref: s.list.uri, name: s.record?.name || 'Starter pack', handle: `starter pack by @${s.creator?.handle || a}`, url: `https://bsky.app/starter-pack/${did}/${b}` };
      }
      const uri = `at://${did}/app.bsky.graph.list/${b}`;
      const l = (await net.json(`${API}app.bsky.graph.getList?list=${enc(uri)}&limit=1`)).list;
      return { ref: uri, name: l?.name || b, handle: `by @${l?.creator?.handle || a}`, url: `https://bsky.app/profile/${did}/lists/${b}` };
    },
    posts: async ref => (await net.json(`${API}app.bsky.feed.getListFeed?list=${enc(ref)}&limit=100`)).feed.filter(f => !f.reason).map(f => bskyPost(f.post)),
    async find(q) {
      const r = await net.json(`${API}app.bsky.graph.searchStarterPacks?q=${enc(q)}&limit=4`);
      return (r.starterPacks || []).map(s => ({ input: s.uri, name: s.record?.name || 'Starter pack', where: 'Bluesky starter pack', note: cut(s.record?.description, 140) || `People picked by @${s.creator?.handle}`, adult: adult(s) || adult(s.creator) }));
    },
  },
  {
    type: 'bluesky', label: 'Bluesky account', likes: true, last: true, help: ['name.bsky.social', 'A Bluesky account. Links to accounts, custom feeds, lists and starter packs work too'],
    match: s => { const m = s.match(/^https?:\/\/(?:www\.)?bsky\.app\/profile\/([^/?#]+)\/?$/i); return m ? bskyActor(decodeURIComponent(m[1])) : isHandle(s.replace(/^@/, '').toLowerCase()) ? s.replace(/^@/, '').toLowerCase() : null; },
    async profile(ref) {
      const p = await net.json(API + 'app.bsky.actor.getProfile?actor=' + enc(ref)).catch(e => { throw e.status === 400 ? userError('Bluesky has no account by that name.') : e; });
      if (membersOnly(p)) throw userError('This person asks apps not to show their posts to people who aren’t signed in to Bluesky, so Zom’s Feed can’t follow them.');
      return { ref: p.did, name: p.displayName || p.handle, handle: '@' + p.handle, url: `https://bsky.app/profile/${p.handle}`, adult: adult(p), warn: adult(p) ? 'Bluesky marks this account as adult.' : '' };
    },
    posts: async ref => (await net.json(`${API}app.bsky.feed.getAuthorFeed?actor=${enc(ref)}&filter=posts_no_replies&limit=60`)).feed.filter(f => !f.reason).map(f => bskyPost(f.post)),
    async find(q) {
      const r = await net.json(`${API}app.bsky.actor.searchActors?q=${enc(q)}&limit=8`);
      return r.actors.filter(a => !membersOnly(a) && a.handle !== 'handle.invalid').map(a => ({ input: a.handle, name: a.displayName || a.handle, where: 'Bluesky account', note: cut(a.description, 140), adult: adult(a) }));
    },
  },
];
