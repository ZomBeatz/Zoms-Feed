// The fediverse: thousands of independent servers that talk to each other. Covers Mastodon and its
// relatives, Lemmy, PieFed and Mbin communities, Pixelfed, Misskey, PeerTube, Threads accounts that share
// there, Loops, Flipboard and more. Servers that don't answer strangers are read through a big one that does.
import * as net from '../net.mjs';
import { IMG, VID, cut, enc, host, name, picture, plain, post, ts, userError, video } from './common.mjs';

const BIG = { people: 'mastodon.social', communities: 'lemmy.world', videos: 'sepiasearch.org' };
const HOST = '([\\w-]+(?:\\.[\\w-]+)*\\.[a-z]{2,})';
const rx = (s, f = 'i') => new RegExp(s.replace('HOST', HOST), f);

// What kind of server is this? Fediverse servers say so in a standard place.
const kinds = new Map();
export async function software(h) {
  if (kinds.has(h)) return kinds.get(h);
  let kind = '';
  try {
    const link = (await net.json(`https://${h}/.well-known/nodeinfo`)).links?.filter(l => /nodeinfo/.test(l.rel)).pop()?.href;
    if (link) kind = String((await net.json(new URL(link, `https://${h}`).href)).software?.name || '').toLowerCase();
  } catch (e) { if (e.net) throw e; }
  if (kinds.size > 500) kinds.clear();
  kinds.set(h, kind); return kind;
}
const gone = e => { throw e.status === 404 || e.status === 400 ? userError('That community wasn’t found there. Check the name, or search for the subject.') : e; };
const SAFE = { nsfw: 'This community is marked adult.' };

// ---------------- Lemmy, PieFed and Mbin communities ----------------
export function lemmyPost(v, home) {
  const p = v.post, u = p.url || '', ct = p.url_content_type || '', d = p.image_details || v.image_details || {}, alt = p.alt_text || '';
  const media = [];
  if (u && (ct.startsWith('video/') || VID.test(u))) media.push(video(u.replace(/\.gifv(?=\?|$)/i, '.mp4'), { alt }));
  else if (u && (ct.startsWith('image/') || IMG.test(u))) media.push(picture(u, { alt, w: d.width || 0, h: d.height || 0, backup: p.thumbnail_url }));
  else if (p.thumbnail_url && !u) media.push(picture(p.thumbnail_url));
  // Extra pictures people put in the text of the post.
  for (const m of (p.body || '').matchAll(/!\[([^\]]*)\]\((https:\/\/[^)\s]+)/g)) if (IMG.test(m[2]) && m[2] !== u) media.push(picture(m[2], { alt: m[1] }));
  const body = String(p.body || '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
  return post({
    id: p.ap_id || home + p.id, at: ts(p.published || p.published_at), text: [p.title || p.name, body.length < 300 ? body : ''].filter(Boolean).join('\n'), media, nsfw: p.nsfw || v.community?.nsfw, link: p.ap_id,
    score: v.counts?.score ?? p.score, author: v.creator?.display_name || v.creator?.name || v.creator?.user_name, skip: !!(p.featured_community || p.featured_local || p.sticky || p.deleted || p.removed),
  });
}
const lemmySorts = { hot: 'Hot right now', top: 'Top today', week: 'Top this week', new: 'Newest' };
const communities = {
  likes: true, sorts: lemmySorts, ranked: sort => sort !== 'new',
  match: s => {
    let m = s.match(rx('^https?:\\/\\/HOST\\/(?:c|m)\\/([\\w.-]+)(?:@([\\w.-]+))?(?:[/?#].*)?$')); if (m) return `${host(m[1])}|${name(m[2])}${m[3] ? '@' + host(m[3]) : ''}`;
    m = s.match(rx('^(?:!|c\\/)([\\w.-]+)@HOST$')); return m && `${host(m[2])}|${name(m[1])}`;
  },
};
const lemmy = {
  ...communities, type: 'lemmy', label: 'Lemmy community', help: ['c/memes@lemmy.world', 'A Lemmy, PieFed or Mbin community. Links work too'],
  async profile(ref) {
    const [h, c] = ref.split('|'), kind = await software(h);
    if (kind === 'peertube') return { type: 'peertube', ...await peertube.profile(`${h}|video-channels|${c}`) };
    if (kind === 'piefed') return { type: 'piefed', ...await piefed.profile(ref) };
    if (kind === 'mbin') return { type: 'mbin', ...await mbin.profile(ref) };
    const full = c.includes('@') ? c : `${c}@${h}`;
    const via = !kind || kind === 'lemmy' ? h : BIG.communities, at = via === h ? c : full;
    const v = (await net.json(`https://${via}/api/v3/community?name=${enc(at)}`).catch(gone)).community_view?.community; if (!v) throw userError('That community wasn’t found.');
    return { ref: `${via}|${at}`, name: v.title || v.name, handle: `c/${full}`, url: v.actor_id || `https://${h}/c/${c}`, adult: !!v.nsfw, warn: v.nsfw ? SAFE.nsfw : '' };
  },
  async posts(ref, { sort = 'hot' } = {}) {
    const [h, c] = ref.split('|');
    return (await net.json(`https://${h}/api/v3/post/list?community_name=${enc(c)}&sort=${{ hot: 'Hot', top: 'TopDay', week: 'TopWeek', new: 'New' }[sort] || 'Hot'}&limit=50`)).posts.map(v => lemmyPost(v, h));
  },
  async find(q) {
    const r = await net.json(`https://${BIG.communities}/api/v3/search?q=${enc(q)}&type_=Communities&sort=TopAll&listing_type=All&limit=12`);
    return r.communities.map(({ community: c, counts }) => ({ input: `c/${c.name}@${new URL(c.actor_id).hostname}`, name: c.title || c.name, where: 'Lemmy', note: `${counts.subscribers.toLocaleString('en-US')} members on ${new URL(c.actor_id).hostname}`, size: counts.subscribers, adult: !!c.nsfw })).filter(c => c.size > 20);
  },
};
export const mbinPost = v => {
  const i = v.image, u = v.url || '', file = i?.storageUrl || i?.sourceUrl, media = [];
  if (VID.test(u)) media.push(video(u.replace(/\.gifv(?=\?|$)/i, '.mp4')));
  else if (file && (!u || IMG.test(u))) media.push(picture(file, { alt: i.altText, w: i.width || 0, h: i.height || 0, backup: i.sourceUrl })); // a picture on a link to an article is only its thumbnail
  else if (IMG.test(u)) media.push(picture(u));
  return post({ id: v.apId || 'mbin' + v.entryId, at: ts(v.createdAt), text: [v.title, v.body && v.body.length < 300 ? plain(v.body.replace(/!\[[^\]]*\]\([^)]*\)/g, '')) : ''].filter(Boolean).join('\n'), media, nsfw: v.isAdult, link: v.apId || '', score: (v.favourites || 0) + (v.uv || 0), author: v.user?.title || v.user?.username, skip: !!v.isPinned });
};
const mbin = {
  ...communities, type: 'mbin', label: 'Mbin community', match: () => null,
  async profile(ref) {
    const [h, c] = ref.split('|'), v = await net.json(`https://${h}/api/magazine/name/${enc(c)}`).catch(gone);
    return { ref: `${h}|${v.magazineId}`, name: v.title || v.name, handle: `m/${c.includes('@') ? c : c + '@' + h}`, url: `https://${h}/m/${c}`, adult: !!v.isAdult, warn: v.isAdult ? SAFE.nsfw : '' };
  },
  posts: async (ref, { sort = 'hot' } = {}) => { const [h, id] = ref.split('|'); return (await net.json(`https://${h}/api/magazine/${enc(id)}/entries?perPage=50&sort=${{ hot: 'hot', top: 'top&time=1d', week: 'top&time=1w', new: 'newest' }[sort] || 'hot'}`)).items.map(mbinPost); },
};
const piefed = {
  ...communities, type: 'piefed', label: 'PieFed community', match: () => null,
  async profile(ref) {
    const [h, c] = ref.split('|'), v = (await net.json(`https://${h}/api/alpha/community?name=${enc(c)}`).catch(gone)).community_view?.community; if (!v) throw userError('That community wasn’t found.');
    return { ref, name: v.title || v.name, handle: `c/${c}${c.includes('@') ? '' : '@' + h}`, url: v.actor_id || `https://${h}/c/${c}`, adult: !!v.nsfw, warn: v.nsfw ? SAFE.nsfw : '' };
  },
  async posts(ref, { sort = 'hot' } = {}) {
    const [h, c] = ref.split('|');
    return (await net.json(`https://${h}/api/alpha/post/list?community_name=${enc(c)}&sort=${{ hot: 'Hot', top: 'TopDay', week: 'TopWeek', new: 'New' }[sort] || 'Hot'}&limit=50`)).posts.map(v => lemmyPost(v, h));
  },
};

// ---------------- Mastodon and everything that speaks its language ----------------
export function mastoPost(s) {
  const st = s.reblog || s;
  const media = (st.media_attachments || []).map(m => ({ url: m.url || m.remote_url, kind: m.type === 'image' ? 'image' : m.type === 'gifv' || m.type === 'video' ? 'video' : '', w: m.meta?.original?.width || 0, h: m.meta?.original?.height || 0, alt: cut(m.description, 500), loop: m.type === 'gifv', backup: m.type === 'image' ? m.preview_url : '' }));
  return post({
    id: st.uri || st.url, at: ts(st.created_at), text: plain(st.content), media, nsfw: st.sensitive, labels: st.sensitive && st.spoiler_text ? [cut(st.spoiler_text, 60)] : [], link: st.url || st.uri,
    score: (st.favourites_count || 0) + (st.reblogs_count || 0), author: st.account?.display_name || st.account?.acct, skip: !!st.in_reply_to_id || !!s.reblog,
  });
}
const statuses = (h, id) => net.json(`https://${h}/api/v1/accounts/${enc(id)}/statuses?only_media=true&exclude_replies=true&exclude_reblogs=true&limit=40`);
const mastodon = {
  type: 'mastodon', label: 'Fediverse account', likes: true, help: ['@name@mastodon.social', 'Someone on Mastodon, Pixelfed, Threads, Misskey, PeerTube or any other fediverse server'],
  match: s => {
    let m = s.match(rx('^https?:\\/\\/HOST\\/@([\\w.-]+)(?:@([\\w.-]+))?\\/?$')); if (m && !/(^|\.)(tiktok|youtube|medium|odysee)\.com$/i.test(m[1])) return `${host(m[1]).replace(/^(www\.)?threads\.com$|^www\.threads\.net$/, 'threads.net')}|${name(m[2])}${m[3] ? '@' + host(m[3]) : ''}`;
    m = s.match(rx('^@([\\w.-]+)@HOST$')); return m && `${host(m[2])}|${name(m[1])}`;
  },
  async profile(ref) {
    let [h, n] = ref.split('|'); if (n.includes('@')) [n, h] = n.split('@');
    const full = `${n}@${h}`, kind = h === 'threads.net' ? 'threads' : await software(h);
    if (kind === 'peertube') return { type: 'peertube', ...await peertube.profile(`${h}|accounts|${n}`) };
    if (/^(misskey|sharkey|firefish|iceshrimp|calckey|foundkey|cherrypick)/.test(kind)) return feedAt(`https://${h}/@${n}.rss`, full);
    if (kind === 'pixelfed') return feedAt(`https://${h}/users/${n}.atom`, full);
    // Ask their own server first. If it doesn't answer strangers, ask the biggest one.
    let first;
    for (const [via, acct] of [...(kind === 'threads' ? [] : [[h, n]]), [BIG.people, full]]) {
      try {
        const a = await net.json(`https://${via}/api/v1/accounts/lookup?acct=${enc(acct)}`);
        await statuses(via, a.id);
        return { ref: `${via}|${acct}|${a.id}`, name: a.display_name || a.username, handle: '@' + full, url: a.url, warn: '' };
      } catch (e) { first ||= e; }
    }
    throw first.status === 404 ? userError(kind === 'threads' ? 'That Threads account doesn’t share its posts with the fediverse, so Zom’s Feed can’t read it.' : 'No account by that name was found there.') : first;
  },
  posts: async ref => { const [h, , id] = ref.split('|'); return (await statuses(h, id)).map(mastoPost); },
};
async function feedAt(url, handle) {
  const { rss } = await import('./feeds.mjs');
  return { type: 'rss', ...await rss.profile(url), handle: '@' + handle };
}
const tag = {
  type: 'mastodon-tag', label: 'Fediverse hashtag', likes: true, help: ['#catsofmastodon', 'A hashtag across the fediverse'],
  match: s => {
    let m = s.match(rx('^https?:\\/\\/HOST\\/tags?\\/([\\p{L}\\p{N}_]+)', 'iu')); if (m && !/pixelfed/i.test(m[1]) && !/^(www\.)?(coub|tumblr|instagram|deviantart|flickr)\.com$/i.test(m[1])) return `${host(m[1])}|${name(m[2])}`;
    m = s.match(rx('^#([\\p{L}\\p{N}_]+)(?:@HOST)?$', 'iu')); return m && `${host(m[2] || BIG.people)}|${name(m[1])}`;
  },
  async profile(ref) {
    const [h, t] = ref.split('|'); await net.json(`https://${h}/api/v1/timelines/tag/${enc(t)}?limit=1`);
    return { ref, name: '#' + t, handle: `#${t}@${h}`, url: `https://${h}/tags/${enc(t)}` };
  },
  posts: async ref => { const [h, t] = ref.split('|'); return (await net.json(`https://${h}/api/v1/timelines/tag/${enc(t)}?only_media=true&limit=40`)).map(mastoPost); },
  async find(q) {
    const r = await net.json(`https://${BIG.people}/api/v2/search?q=${enc(q.replace(/\s+/g, ''))}&type=hashtags&limit=6`);
    return r.hashtags.map(t => ({ t, uses: (t.history || []).reduce((n, d) => n + +d.uses, 0) })).filter(x => x.uses).map(({ t, uses }) => ({ input: '#' + t.name, name: '#' + t.name, where: 'Fediverse hashtag', note: `Used ${uses.toLocaleString('en-US')} ${uses === 1 ? 'time' : 'times'} this week`, size: uses }));
  },
};
// Everything popular on one Lemmy or PeerTube server, whatever the subject.
const lemmyAll = {
  type: 'lemmy-popular', label: 'Popular on Lemmy', likes: true, sorts: lemmySorts, ranked: sort => sort !== 'new', match: () => null,
  profile: async h => ({ ref: h, name: `Popular on ${h}`, handle: `popular@${h}`, url: `https://${h}/`, warn: 'This has every subject on the server, politics and news too. The “keep it light” words in Settings help.' }),
  posts: async (h, { sort = 'hot' } = {}) => (await net.json(`https://${h}/api/v3/post/list?type_=All&sort=${{ hot: 'Hot', top: 'TopDay', week: 'TopWeek', new: 'New' }[sort] || 'Hot'}&limit=50`)).posts.map(v => lemmyPost(v, h)),
};
const peertubeAll = {
  type: 'peertube-popular', label: 'Popular on PeerTube', likes: true, ranked: () => true, match: () => null,
  profile: async h => ({ ref: h, name: `Popular on ${h}`, handle: `popular@${h}`, url: `https://${h}/` }),
  posts: async h => (await net.json(`https://${h}/api/v1/videos?sort=-trending&count=50&nsfw=false`)).data.map(v => clip(h, v)),
};
const trends = {
  type: 'mastodon-trends', label: 'Popular on the fediverse', likes: true, ranked: () => true, help: ['popular@mastodon.social', 'What’s popular today on a Mastodon, Lemmy or PeerTube server'],
  match: s => { const m = s.match(rx('^(?:popular|trending)@HOST$')) || s.match(rx('^https?:\\/\\/HOST\\/explore\\/?$')); return m && host(m[1]); },
  profile: async h => {
    const kind = await software(h);
    if (kind === 'lemmy') return { type: 'lemmy-popular', ...await lemmyAll.profile(h) };
    if (kind === 'peertube') return { type: 'peertube-popular', ...await peertubeAll.profile(h) };
    await net.json(`https://${h}/api/v1/trends/statuses?limit=1`); return { ref: h, name: `Popular on ${h}`, handle: `popular@${h}`, url: `https://${h}/explore` };
  },
  posts: async h => (await net.json(`https://${h}/api/v1/trends/statuses?limit=40`)).map(mastoPost),
};

// ---------------- PeerTube ----------------
const clip = (h, v) => post({
  id: v.url || `https://${h}/w/${v.uuid}`, at: ts(v.publishedAt), text: [v.name, v.truncatedDescription && v.truncatedDescription.length < 200 ? v.truncatedDescription : ''].filter(Boolean).join('\n'), nsfw: v.nsfw, link: v.url || `https://${h}/w/${v.uuid}`,
  score: v.likes, author: v.channel?.displayName || v.account?.displayName, media: [video(`peertube:${v.url ? new URL(v.url).hostname : h}/${v.uuid}`)], skip: v.isLive || v.duration > 600,
});
const peertube = {
  type: 'peertube', label: 'PeerTube channel', likes: true, help: ['https://framatube.org/c/…', 'A PeerTube channel or account. Videos up to 10 minutes'],
  match: s => { const m = s.match(rx('^https?:\\/\\/HOST\\/(a|video-channels|accounts)\\/([\\w.@-]+)')); return m && `${host(m[1])}|${m[2] === 'video-channels' ? 'video-channels' : 'accounts'}|${m[3]}`; },
  async profile(ref) {
    const [h, kind, n] = ref.split('|'), c = await net.json(`https://${h}/api/v1/${kind}/${enc(n)}`);
    return { ref, name: c.displayName || c.name, handle: `${n}${n.includes('@') ? '' : '@' + h}`, url: c.url || `https://${h}/${kind === 'accounts' ? 'a' : 'c'}/${n}` };
  },
  posts: async ref => { const [h, kind, n] = ref.split('|'); return (await net.json(`https://${h}/api/v1/${kind}/${enc(n)}/videos?count=40&sort=-publishedAt&nsfw=both`)).data.map(v => clip(h, v)); },
};
const peertubeWord = {
  type: 'peertube-search', label: 'PeerTube videos about something', likes: true, ageless: true, help: ['peertube: capybara', 'Short videos about something, from every PeerTube server'],
  match: s => { const m = s.match(/^peertube:\s*(.{2,60})$/i); return m && m[1].trim(); },
  profile: async q => ({ ref: q, name: `Videos: ${q}`, handle: `peertube: ${q}`, url: `https://${BIG.videos}/search?search=${enc(q)}` }),
  posts: async q => (await net.json(`https://${BIG.videos}/api/v1/search/videos?search=${enc(q)}&count=40&sort=-publishedAt&durationMax=240&nsfw=false`)).data.map(v => clip(BIG.videos, v)),
};
// Picks the best version of a video that still fits your size limit.
export async function peertubeAddress(ref, limit) {
  const [h, id] = ref.split('/'), v = await net.json(`https://${host(h)}/api/v1/videos/${enc(id)}`);
  const all = [...(v.files || []), ...(v.streamingPlaylists || []).flatMap(p => p.files || [])].filter(f => /^https:/.test(f.fileUrl) && f.size && f.size < limit && (f.resolution?.id || 0) > 0 && (f.resolution?.id || 0) <= 1080);
  const best = all.sort((a, b) => b.resolution.id - a.resolution.id)[0];
  if (!best) throw userError('That video is bigger than your limit.', { status: 413 });
  return best.fileUrl;
}

export default [trends, lemmyAll, peertubeAll, mastodon, tag, lemmy, piefed, mbin, peertube, peertubeWord];
