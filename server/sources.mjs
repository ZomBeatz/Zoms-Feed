// Readers for every kind of place Zom's Feed can follow. All of them only read public posts,
// and all of them go online through net.mjs. Each one turns posts into the same shape:
//   { key, at, text, media: [{ url, kind: 'image'|'video', w, h, alt }], ad, nsfw, labels, link, score, author }
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as net from './net.mjs';

const { userError } = net;
export const trust = net.trust;
// Pictures must come over https, or from a bridge you added yourself in Settings.
const okMedia = u => /^https:\/\//i.test(u || '') || (/^http:\/\//i.test(u || '') && net.isTrusted(u));
const BRIDGE_HINT = ' If you run a feed bridge like RSSHub or RSS-Bridge on your own server, add it under Settings, then paste the feed link it makes for that account.';
const ADS = /(#ad\b|#ads\b|#sponsored|\bsponsored\b|\bpromo code\b|\bdiscount code\b|\buse (my )?code\b|\baffiliate\b|\blink in bio\b|\d+% off\b|\bshop now\b)/i;
const ADULT = new Set(['porn', 'sexual', 'nudity', 'graphic-media', 'gore', 'sexual-figurative']);
const IMG = /\.(jpe?g|png|gif|webp|avif)(\?|$)/i, VID = /\.(mp4|webm|gifv)(\?|$)/i;
const hash = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);
const host = h => { const s = String(h || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''); if (!/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*$/.test(s)) throw userError('That doesn’t look like a website name.'); return s; };
const name = s => { if (!/^[\w.-]{1,80}$/.test(s)) throw userError('That name has characters Zom’s Feed can’t use.'); return s; };
const entity = s => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|#39|nbsp);/gi, (m, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' })[e.toLowerCase()] ?? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)));
export const plain = html => entity(String(html || '').replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 2000);
const isAd = (...t) => ADS.test(t.join(' '));
const ts = s => Date.parse(s) || 0;

// ---------------- what was pasted? ----------------
// Accepts links, handles, "c/memes@lemmy.world", "#memes@mastodon.social", "@user@server", "name.tumblr.com", a feed URL, or a folder path.
export function parse(input) {
  let s = String(input || '').trim();
  if (!s) throw userError('Paste a link, handle or name.');
  if (s.startsWith('/') || s.startsWith('~/') || /^[A-Za-z]:\\/.test(s)) return { type: 'folder', ref: s.replace(/^~(?=\/)/, process.env.HOME || '~') };
  let m;
  if ((m = s.match(/^https?:\/\/(?:www\.)?bsky\.app\/profile\/([^/?#]+)\/feed\/([^/?#]+)/i))) return { type: 'bluesky-feed', ref: `${decodeURIComponent(m[1])}|${name(m[2])}` };
  if ((m = s.match(/^https?:\/\/(?:www\.)?bsky\.app\/profile\/([^/?#]+)/i))) return { type: 'bluesky', ref: bskyActor(decodeURIComponent(m[1])) };
  if ((m = s.match(/^https?:\/\/([^/]+)\/c\/([\w.-]+)(?:@([\w.-]+))?/i))) return { type: 'lemmy', ref: `${host(m[1])}|${name(m[2])}${m[3] ? '@' + host(m[3]) : ''}` };
  if ((m = s.match(/^[!]?(?:c\/)?([\w.-]+)@([\w.-]+\.[a-z]+)$/i)) && (s.startsWith('c/') || s.startsWith('!'))) return { type: 'lemmy', ref: `${host(m[2])}|${name(m[1])}` };
  if ((m = s.match(/^https?:\/\/([^/]+)\/tags\/([\w]+)/i))) return { type: 'mastodon-tag', ref: `${host(m[1])}|${name(m[2])}` };
  if ((m = s.match(/^#(\w+)(?:@([\w.-]+\.[a-z]+))?$/i))) return { type: 'mastodon-tag', ref: `${host(m[2] || 'mastodon.social')}|${name(m[1])}` };
  if ((m = s.match(/^https?:\/\/([^/]+)\/@([\w.-]+)(?:@([\w.-]+))?\/?$/i))) return { type: 'mastodon', ref: `${host(m[1])}|${name(m[2])}${m[3] ? '@' + host(m[3]) : ''}` };
  if ((m = s.match(/^@([\w.-]+)@([\w.-]+\.[a-z]+)$/i))) return { type: 'mastodon', ref: `${host(m[2])}|${name(m[1])}` };
  if ((m = s.match(/^(?:https?:\/\/)?(?:www\.)?tumblr\.com\/(?:blog\/(?:view\/)?)?([\w-]+)/i)) || (m = s.match(/^(?:https?:\/\/)?([\w-]+)\.tumblr\.com\/?$/i))) return { type: 'tumblr', ref: name(m[1].toLowerCase()) };
  // A feed from your own bridge (RSSHub, RSS-Bridge and the like) may be plain http on your network.
  if (/^https?:\/\//i.test(s) && net.isTrusted(s)) return { type: 'rss', ref: s, bridge: true };
  if (/^https?:\/\/(?:www\.|old\.)?reddit\.com\//i.test(s) || /^\/?r\/\w+$/i.test(s)) throw userError('Reddit only shows posts to apps that sign in, so Zom’s Feed can’t read it directly.' + BRIDGE_HINT);
  if (/^https?:\/\/(?:www\.)?(instagram|tiktok|x|twitter|facebook|threads|pinterest|9gag|ifunny|imgur)\.(com|net|co)\//i.test(s)) throw userError('That site only shows posts to people who sign in, so Zom’s Feed can’t read it directly.' + BRIDGE_HINT);
  if (/^https:\/\//i.test(s)) return { type: 'rss', ref: s };
  if (/^http:\/\//i.test(s)) throw userError('Only https addresses are allowed.');
  return { type: 'bluesky', ref: bskyActor(s) };
}

// ---------------- Bluesky ----------------
const BSKY = 'https://public.api.bsky.app/xrpc/';
export function bskyActor(input) {
  const s = String(input || '').trim().replace(/^@/, '').toLowerCase();
  if (/^did:(plc|web):[a-z0-9._:-]+$/.test(s)) return s;
  if (/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*$/.test(s)) return s;
  throw userError('That doesn’t look like a handle or link Zom’s Feed knows. Try name.bsky.social, c/memes@lemmy.world, #memes@mastodon.social, a Tumblr name or a feed link.');
}
function bskyPost(p) {
  const e = p.embed?.$type?.includes('recordWithMedia') ? p.embed.media : p.embed;
  const media = (e?.images || []).slice(0, 4).map(im => ({ url: im.fullsize || im.thumb, kind: 'image', w: im.aspectRatio?.width || 0, h: im.aspectRatio?.height || 0, alt: (im.alt || '').slice(0, 500) }));
  // GIFs picked in the Bluesky app arrive as a link to the GIF itself (usually from Tenor).
  const ex = e?.external;
  if (!media.length && ex?.uri && /\.gif(\?|$)/i.test(ex.uri)) {
    const q = (() => { try { return new URL(ex.uri).searchParams; } catch { return new URLSearchParams(); } })();
    media.push({ url: ex.uri, kind: 'image', w: +q.get('ww') || 0, h: +q.get('hh') || 0, alt: (ex.description || ex.title || '').slice(0, 500) });
  }
  const labels = [...(p.labels || []), ...(p.author.labels || [])].map(l => l.val).filter(v => ADULT.has(v));
  const text = (p.record?.text || '').slice(0, 2000), rkey = p.uri.split('/').pop();
  return { key: hash(p.uri), at: ts(p.indexedAt), text, media, ad: isAd(text, ...media.map(m => m.alt)), nsfw: labels.length > 0, labels, link: `https://bsky.app/profile/${p.author.handle}/post/${rkey}`, score: (p.likeCount || 0) + (p.repostCount || 0), author: p.author.displayName || p.author.handle, reply: !!p.record?.reply };
}

// ---------------- Lemmy ----------------
function lemmyPost(v, base) {
  const p = v.post, u = p.url || '', ct = p.url_content_type || '';
  const media = [];
  if (u && (ct.startsWith('video/') || VID.test(u))) media.push({ url: u.replace(/\.gifv$/, '.mp4'), kind: 'video', alt: p.alt_text || '' });
  else if (u && (ct.startsWith('image/') || IMG.test(u))) media.push({ url: u, kind: 'image', alt: p.alt_text || '' });
  else if (p.thumbnail_url && !u) media.push({ url: p.thumbnail_url, kind: 'image', alt: '' });
  const text = [p.name, p.body && p.body.length < 300 ? p.body : ''].filter(Boolean).join('\n').slice(0, 2000);
  return { key: hash(p.ap_id || base + p.id), at: ts(p.published), text, media, ad: isAd(text), nsfw: !!(p.nsfw || v.community?.nsfw), labels: [], link: p.ap_id || '', score: v.counts?.score || 0, author: v.creator?.display_name || v.creator?.name || '', pinned: !!(p.featured_community || p.featured_local) };
}

// ---------------- Mastodon and the wider fediverse ----------------
function mastoPost(s) {
  const st = s.reblog || s;
  const media = (st.media_attachments || []).slice(0, 4).map(m => ({ url: m.url, kind: m.type === 'image' ? 'image' : m.type === 'gifv' || m.type === 'video' ? 'video' : '', w: m.meta?.original?.width || 0, h: m.meta?.original?.height || 0, alt: (m.description || '').slice(0, 500), loop: m.type === 'gifv' })).filter(m => m.kind && m.url);
  const text = plain(st.content);
  return { key: hash(st.uri || st.url), at: ts(st.created_at), text, media, ad: isAd(text), nsfw: !!st.sensitive, labels: st.sensitive && st.spoiler_text ? [st.spoiler_text.slice(0, 60)] : [], link: st.url || st.uri || '', score: (st.favourites_count || 0) + (st.reblogs_count || 0), author: st.account?.display_name || st.account?.acct || '', reply: !!st.in_reply_to_id, boost: !!s.reblog };
}

// ---------------- RSS, Atom and Tumblr ----------------
const tag = (x, t) => { const m = x.match(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`, 'i')); return m ? m[1] : ''; };
const attr = (x, t, a) => [...x.matchAll(new RegExp(`<${t}\\b[^>]*>`, 'gi'))].map(m => (m[0].match(new RegExp(`\\s${a}=["']([^"']+)["']`, 'i')) || [])[1]).filter(Boolean);
function bestFromImg(tagHtml) {
  const src = (tagHtml.match(/\ssrc=["']([^"']+)["']/i) || [])[1];
  const set = (tagHtml.match(/\ssrcset=["']([^"']+)["']/i) || [])[1];
  if (!set) return src;
  return set.split(',').map(s => s.trim().split(/\s+/)).map(([u, w]) => [u, parseInt(w) || 0]).sort((a, b) => b[1] - a[1])[0][0] || src;
}
export function parseFeed(xml, base) {
  const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) || xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
  return items.slice(0, 40).map(x => {
    const body = entity(tag(x, 'content:encoded') || tag(x, 'content') || tag(x, 'description') || tag(x, 'summary'));
    const link = entity(tag(x, 'link')).trim() || attr(x, 'link', 'href')[0] || '';
    const urls = [];
    for (const t of x.match(/<(media:content|enclosure)\b[^>]*>/gi) || []) {
      const u = (t.match(/\surl=["']([^"']+)["']/i) || [])[1], ty = (t.match(/\stype=["']([^"']+)["']/i) || [])[1] || '';
      if (u) urls.push({ url: entity(u), kind: ty.startsWith('video') || VID.test(u) ? 'video' : ty.startsWith('image') || IMG.test(u) ? 'image' : '' });
    }
    for (const t of body.match(/<img\b[^>]*>/gi) || []) { const u = bestFromImg(t); if (u) urls.push({ url: entity(u), kind: 'image', alt: entity((t.match(/\salt=["']([^"']*)["']/i) || [])[1] || '') }); }
    for (const t of body.match(/<(video|source)\b[^>]*>/gi) || []) { const u = (t.match(/\ssrc=["']([^"']+)["']/i) || [])[1]; if (u && VID.test(u)) urls.push({ url: entity(u), kind: 'video' }); }
    if (!urls.length) for (const u of attr(x, 'media:thumbnail', 'url')) urls.push({ url: entity(u), kind: 'image' });
    const seen = new Set(), media = [];
    for (const m of urls) { if (!m.kind || seen.has(m.url)) continue; try { m.url = new URL(m.url, base).href; } catch { continue; } if (!okMedia(m.url)) continue; seen.add(m.url); media.push({ w: 0, h: 0, alt: '', ...m }); }
    const title = plain(tag(x, 'title')), words = plain(body);
    const text = (title && !words.startsWith(title.slice(0, 30)) && !/^photo$/i.test(title) ? title + (words ? '\n' + words : '') : words || title).slice(0, 2000);
    const cats = (x.match(/<category\b[^>]*>([\s\S]*?)<\/category>/gi) || []).map(c => plain(c).toLowerCase());
    return { key: hash(entity(tag(x, 'guid') || tag(x, 'id')) || link || text), at: ts(tag(x, 'pubDate') || tag(x, 'published') || tag(x, 'updated') || tag(x, 'dc:date')), text, media: media.slice(0, 4), ad: isAd(text), nsfw: cats.some(c => /^(nsfw|18\+|mature|explicit)$/.test(c)), labels: [], link: /^https?:\/\//.test(link) && okMedia(link) ? link : '', score: 0, author: plain(tag(x, 'dc:creator') || tag(tag(x, 'author'), 'name') || '') };
  });
}

// ---------------- a folder on this computer ----------------
const LOCAL = /\.(jpe?g|png|gif|webp|avif|mp4|webm)$/i;
function folderPosts(dir, since) {
  let names;
  try { names = fs.readdirSync(dir); } catch { throw userError('Can’t open that folder. Check the path, and that it’s a folder.'); }
  return names.filter(n => LOCAL.test(n) && !n.startsWith('.')).map(n => {
    const p = path.join(dir, n), st = fs.statSync(p, { throwIfNoEntry: false });
    if (!st?.isFile() || st.size > 40e6) return null;
    return { key: hash(p + st.size), at: st.mtimeMs, text: '', media: [{ url: 'file:' + p, kind: /\.(mp4|webm)$/i.test(n) ? 'video' : 'image', w: 0, h: 0, alt: n.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') }], ad: false, nsfw: false, labels: [], link: '', score: 0, author: '' };
  }).filter(x => x && x.at > since).sort((a, b) => a.at - b.at).slice(-3000);
}

// ---------------- the shared front door ----------------
export const KINDS = {
  'bluesky': 'Bluesky account', 'bluesky-feed': 'Bluesky feed', 'lemmy': 'Lemmy community', 'mastodon': 'Mastodon account',
  'mastodon-tag': 'Mastodon hashtag', 'tumblr': 'Tumblr blog', 'rss': 'Website feed', 'folder': 'Folder on this computer',
};

// Look a source up before following it: is it real, what's it called, what's its web page?
export async function profile(input) {
  const s = typeof input === 'string' ? parse(input) : input;
  const [a, b] = s.ref.split('|');
  switch (s.type) {
    case 'bluesky': {
      const p = await net.json(BSKY + 'app.bsky.actor.getProfile?actor=' + encodeURIComponent(s.ref)).catch(e => { throw e.status === 400 ? userError('Bluesky has no account by that name.') : e; });
      return { ...s, ref: p.did, name: p.displayName || p.handle, handle: p.handle, url: `https://bsky.app/profile/${p.handle}`, warn: (p.labels || []).some(l => ADULT.has(l.val)) ? 'Bluesky marks this account as adult.' : '' };
    }
    case 'bluesky-feed': {
      const did = a.startsWith('did:') ? a : (await net.json(BSKY + 'com.atproto.identity.resolveHandle?handle=' + encodeURIComponent(bskyActor(a)))).did;
      const uri = `at://${did}/app.bsky.feed.generator/${b}`;
      const g = await net.json(BSKY + 'app.bsky.feed.getFeedGenerator?feed=' + encodeURIComponent(uri));
      return { ...s, ref: uri, name: g.view?.displayName || b, handle: g.view?.creator?.handle || '', url: `https://bsky.app/profile/${did}/feed/${b}` };
    }
    case 'lemmy': {
      const c = await net.json(`https://${a}/api/v3/community?name=${encodeURIComponent(b)}`);
      const v = c.community_view?.community; if (!v) throw userError('That Lemmy community wasn’t found.');
      return { ...s, name: v.title || v.name, handle: `c/${b}${b.includes('@') ? '' : '@' + a}`, url: v.actor_id || `https://${a}/c/${b}`, warn: v.nsfw ? 'This community is marked adult.' : '' };
    }
    case 'mastodon': {
      const acct = await net.json(`https://${a}/api/v1/accounts/lookup?acct=${encodeURIComponent(b)}`);
      return { ...s, ref: `${a}|${b}|${acct.id}`, name: acct.display_name || acct.username, handle: '@' + acct.acct + (acct.acct.includes('@') ? '' : '@' + a), url: acct.url };
    }
    case 'mastodon-tag': {
      await net.json(`https://${a}/api/v1/timelines/tag/${encodeURIComponent(b)}?limit=1`);
      return { ...s, name: '#' + b, handle: `#${b} on ${a}`, url: `https://${a}/tags/${b}` };
    }
    case 'tumblr': {
      const xml = await net.text(`https://${a}.tumblr.com/rss`);
      return { ...s, name: plain(tag(xml, 'title')) || a, handle: `${a}.tumblr.com`, url: `https://${a}.tumblr.com/` };
    }
    case 'rss': {
      let url = s.ref, xml = await net.text(url);
      if (!/<(rss|feed|rdf:RDF)\b/i.test(xml.slice(0, 2000))) {
        // A web page: look for its feed.
        const found = (xml.match(/<link\b[^>]*type=["']application\/(rss|atom)\+xml["'][^>]*>/i) || [])[0];
        const href = found && (found.match(/\shref=["']([^"']+)["']/i) || [])[1];
        if (!href) throw userError('That page has no feed Zom’s Feed can read.');
        url = new URL(entity(href), url).href; xml = await net.text(url);
      }
      const t = plain(tag(xml, 'title')) || new URL(url).hostname;
      return { ...s, ref: url, name: t.slice(0, 80), handle: new URL(url).hostname, url: entity(tag(xml.split(/<item|<entry/i)[0], 'link')).trim() || url };
    }
    case 'folder': {
      const dir = path.resolve(s.ref);
      if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw userError('Can’t find that folder.');
      return { ...s, ref: dir, name: path.basename(dir), handle: dir, url: '' };
    }
  }
  throw userError('Zom’s Feed doesn’t know that kind of source.');
}

// New posts with pictures or videos, newer than `since` (ms), oldest first.
export async function posts(src, since = 0, opt = {}) {
  const [a, b, c] = src.ref.split('|'), sort = opt.sort || 'hot';
  let list;
  switch (src.type) {
    case 'bluesky': list = (await net.json(`${BSKY}app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(src.ref)}&filter=posts_with_media&limit=40`)).feed.filter(f => !f.reason).map(f => bskyPost(f.post)); break;
    case 'bluesky-feed': list = (await net.json(`${BSKY}app.bsky.feed.getFeed?feed=${encodeURIComponent(src.ref)}&limit=50`)).feed.map(f => bskyPost(f.post)); break;
    case 'lemmy': list = (await net.json(`https://${a}/api/v3/post/list?community_name=${encodeURIComponent(b)}&sort=${{ hot: 'Hot', top: 'TopDay', new: 'New' }[sort] || 'Hot'}&limit=40`)).posts.map(v => lemmyPost(v, a)).filter(p => !p.pinned); break;
    case 'mastodon': list = (await net.json(`https://${a}/api/v1/accounts/${encodeURIComponent(c)}/statuses?only_media=true&exclude_replies=true&exclude_reblogs=true&limit=40`)).map(mastoPost); break;
    case 'mastodon-tag': list = (await net.json(`https://${a}/api/v1/timelines/tag/${encodeURIComponent(b)}?only_media=true&limit=40`)).map(mastoPost).filter(p => !p.boost); break;
    case 'tumblr': list = parseFeed(await net.text(`https://${a}.tumblr.com/rss`), `https://${a}.tumblr.com/`); break;
    case 'rss': list = parseFeed(await net.text(src.ref), src.ref); break;
    case 'folder': return folderPosts(src.ref, 0); // copied files keep old dates, so anything not seen yet counts
    default: throw userError('Zom’s Feed doesn’t know that kind of source.');
  }
  // Hot and top lists aren't in time order, so for those everything not seen before counts as new.
  const ranked = src.type === 'lemmy' && sort !== 'new';
  for (const p of list) p.media = p.media.filter(m => okMedia(m.url));
  return list.filter(p => p.media.length && !p.reply && (ranked || p.at > since)).sort((x, y) => x.at - y.at);
}

export async function download(url, opt = {}) {
  // Files on this computer are only ever read for a folder you added yourself. A website can't
  // point Zom's Feed at your files, because everything it sends must be an https address.
  if (url.startsWith('file:')) {
    if (!opt.local) return null;
    const p = url.slice(5);
    try { const buf = fs.readFileSync(p); const t = net.sniff(buf); return t ? { buf, ...t } : null; } catch { return null; }
  }
  return net.media(url, opt);
}

// Places worth trying, all checked to work without signing in.
export const SUGGESTED = [
  { input: 'c/memes@lemmy.world', name: 'Memes', where: 'Lemmy', note: 'General memes. No politics allowed there.', kid: false },
  { input: 'c/memes@lemmy.ml', name: 'Memes', where: 'Lemmy', note: 'Another big general one.', kid: false },
  { input: 'c/programmer_humor@programming.dev', name: 'Programmer humor', where: 'Lemmy', note: 'Jokes about code.', kid: true },
  { input: '#catsofmastodon@mastodon.social', name: 'Cats of Mastodon', where: 'Mastodon', note: 'Cat pictures, all day.', kid: true },
  { input: '#dogsofmastodon@mastodon.social', name: 'Dogs of Mastodon', where: 'Mastodon', note: 'Dog pictures, all day.', kid: true },
  { input: '#memes@mastodon.social', name: '#memes', where: 'Mastodon', note: 'Anything tagged memes.', kid: false },
  { input: 'memes.tumblr.com', name: 'Memes & Feels', where: 'Tumblr', note: 'Humor and internet culture.', kid: false },
];
