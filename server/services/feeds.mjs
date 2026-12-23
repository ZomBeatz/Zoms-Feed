// Anything with an RSS or Atom feed: Tumblr, Pinterest, Flickr, DeviantArt, ArtStation, Odysee,
// web comics, blogs and news sites.
import * as net from '../net.mjs';
import { IMG, VID, enc, entity, name, picture, plain, post, ts, userError, video } from './common.mjs';

const tag = (x, t) => { const m = x.match(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`, 'i')); return m ? m[1] : ''; };
const attrOf = (t, a) => entity((t.match(new RegExp(`\\s${a}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i')) || []).slice(1).find(Boolean) || '');
const tags = (x, t) => x.match(new RegExp(`<(?:${t})\\b[^>]*>`, 'gi')) || [];
// Sites offer the same picture in several sizes. This takes the biggest.
function bestFromImg(t) {
  const set = attrOf(t, 'srcset') || attrOf(t, 'data-srcset');
  const all = set.split(/,\s+/).map(s => s.trim().split(/\s+/)).filter(([u]) => u).map(([u, w]) => [u, parseFloat(w) || 0]).sort((a, b) => b[1] - a[1]);
  const lazy = attrOf(t, 'data-src') || attrOf(t, 'data-lazy-src') || attrOf(t, 'data-original');
  return all[0]?.[0] || lazy || attrOf(t, 'src');
}
// Counters and icons that blogs slip into their posts.
const JUNK = /(^|\.)(feedburner|feedsportal|doubleclick|gravatar)\.com$|^pixel\.|^stats\./i;
// Bigger copies of pictures these sites link to in a small size.
const bigger = u => u.replace(/^(https:\/\/i\.pinimg\.com\/)\d+x(?:\d+)?\//, '$1736x/').replace(/^(https:\/\/live\.staticflickr\.com\/.+)_[mstnqw]\.jpg$/, '$1_b.jpg');

export function parseFeed(xml, base) {
  const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) || xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
  return withoutRefrains(items.slice(0, 60).map(x => {
    const body = entity(tag(x, 'content:encoded') || tag(x, 'content') || tag(x, 'description') || tag(x, 'summary'));
    const link = entity(tag(x, 'link')).trim() || attrOf(tags(x, 'link').find(l => !/rel=["'](?:self|enclosure|replies)/i.test(l)) || '', 'href') || entity(tag(x, 'guid')).trim();
    const urls = [], add = (u, kind, alt = '') => { if (u && kind) urls.push({ u, kind, alt }); };
    // One post can list the same picture in several sizes, so keep the widest.
    const listed = tags(x, 'media:content|enclosure').map(t => ({ u: attrOf(t, 'url'), type: attrOf(t, 'type') + ' ' + attrOf(t, 'medium'), w: +attrOf(t, 'width') || 0 })).filter(m => m.u)
      .map(m => ({ ...m, kind: /video/.test(m.type) || VID.test(m.u) ? 'video' : /image/.test(m.type) || IMG.test(m.u) ? 'image' : '' })).filter(m => m.kind);
    for (const l of tags(x, 'link')) if (/rel=["']enclosure/i.test(l)) listed.push({ u: attrOf(l, 'href'), kind: /video/.test(attrOf(l, 'type')) ? 'video' : /image/.test(attrOf(l, 'type')) ? 'image' : '', w: 0 });
    const sized = listed.filter(m => m.kind === 'image' && m.w), movie = listed.find(m => m.kind === 'video');
    if (movie) add(movie.u, 'video'); else if (sized.length > 1 && /<media:group/i.test(x) === false && new Set(sized.map(m => m.w)).size === sized.length) add(sized.sort((a, b) => b.w - a.w)[0].u, 'image'); else for (const m of listed) add(m.u, m.kind);
    if (!movie) {
      for (const t of tags(body, 'video|source')) { const u = attrOf(t, 'src'); if (VID.test(u)) add(u, 'video'); }
      const imgs = tags(body, 'img'), ready = urls.filter(m => m.kind === 'image').length;
      // A lone listed picture and a lone one in the text are the same picture.
      if (!ready || imgs.length > ready) for (const t of imgs) if (!(+attrOf(t, 'width') > 0 && +attrOf(t, 'width') < 50)) add(bestFromImg(t), 'image', attrOf(t, 'alt') || attrOf(t, 'title'));
    }
    if (!urls.length) for (const t of tags(x, 'media:thumbnail')) add(attrOf(t, 'url'), 'image');
    const seen = new Set(), media = [];
    for (const { u, kind, alt } of urls) {
      let v; try { v = new URL(u, base); } catch { continue; }
      const mine = net.isTrusted(v.href); if (v.protocol === 'http:' && !mine) v.protocol = 'https:';
      // The same picture often appears again in another size: compare without the size part.
      const same = v.hostname + v.pathname.replace(/-\d+x\d+(?=\.\w+$)|(?<=^\/)\d+x(?:\d+)?(?=\/)|_[a-z](?=\.jpg$)|\/s\d+x\d+(?:_c\d)?(?=\/)/g, '');
      if (v.protocol !== 'https:' && !mine || seen.has(same) || JUNK.test(v.hostname)) continue;
      seen.add(same); const big = kind === 'image' ? bigger(v.href) : v.href;
      media.push(kind === 'video' ? video(big, { alt }) : picture(big, { alt, backup: big !== v.href ? v.href : '' }));
    }
    const title = plain(tag(x, 'title')), words = plain(body);
    const cats = (x.match(/<category\b[^>]*>([\s\S]*?)<\/category>/gi) || []).map(c => plain(c).toLowerCase()), rating = plain(tag(x, 'media:rating')).toLowerCase();
    const joke = media.length === 1 && !media[0].alt ? attrOf(tags(body, 'img')[0] || '', 'title') : '';
    return post({
      id: entity(tag(x, 'guid') || tag(x, 'id')).trim() || link || title + words, at: ts(plain(tag(x, 'pubDate') || tag(x, 'published') || tag(x, 'updated') || tag(x, 'dc:date'))),
      text: title && !words.startsWith(title.slice(0, 30)) && !/^photo$/i.test(title) ? title + (words ? '\n' + words : '') : words || title, media: media.map(m => ({ ...m, alt: m.alt || joke })),
      nsfw: /^adult$/.test(rating) || cats.some(c => /^(nsfw|18\+|mature|explicit|adult)$/.test(c)), link, author: plain(tag(x, 'dc:creator') || tag(x, 'media:credit') || tag(tag(x, 'author'), 'name')),
    });
  }));
}
// Many feeds put the same line under every post, like “Support us on Patreon”. Those lines go.
function withoutRefrains(list) {
  const count = new Map(); for (const p of list) for (const l of new Set(p.text.split('\n'))) count.set(l, (count.get(l) || 0) + 1);
  if (list.length > 3) for (const p of list) p.text = p.text.split('\n').filter(l => count.get(l) <= list.length / 2).join('\n').trim();
  return list;
}
const isFeed = x => /<(rss|feed|rdf:RDF)\b/i.test(x.slice(0, 3000));
const titleOf = x => plain(tag(x.split(/<(?:item|entry)\b/i)[0], 'title'));

// Reads a feed, or finds the feed that belongs to a web page.
async function open(url) {
  let p = await net.page(url);
  if (isFeed(p.text)) return p;
  const links = (p.text.match(/<link\b[^>]*>/gi) || []).filter(l => /type=["']application\/(rss|atom)\+xml/i.test(l) && !/comments/i.test(attrOf(l, 'title') + attrOf(l, 'href')));
  const tries = links.length ? [attrOf(links[0], 'href')] : ['/feed', '/rss.xml', '/feed.xml', '/atom.xml'];
  for (const t of tries) { try { const q = await net.page(new URL(t, p.url).href); if (isFeed(q.text)) return q; } catch {} }
  throw userError('That page has no feed Zom’s Feed can read.');
}
const read = async url => { const p = await net.page(url); if (!isFeed(p.text)) throw userError('That feed isn’t there anymore.'); return parseFeed(p.text, p.url); };

// A site with its own way of making feed addresses. `feed(ref)` is the address, `web(ref)` the page people know.
const site = (type, label, help, { match, feed, web, called, traits = {} }) => ({
  type, label, help, match, ...traits,
  async profile(ref) { const p = await open(feed(ref)); return { ref, name: called?.(ref, titleOf(p.text)) || titleOf(p.text) || ref, handle: web(ref).replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, ''), url: web(ref) }; },
  posts: ref => read(feed(ref)),
});
const tumblr = site('tumblr', 'Tumblr blog', ['name.tumblr.com', 'A Tumblr blog'], {
  match: s => { const m = s.match(/^(?:https?:\/\/)?(?:www\.)?tumblr\.com\/(?:blog\/(?:view\/)?)?([\w-]+)/i) || s.match(/^(?:https?:\/\/)?([\w-]+)\.tumblr\.com\/?(?:rss)?$/i); return m && !/^(tagged|explore|dashboard|login|search|www)$/i.test(m[1]) ? name(m[1].toLowerCase()) : null; },
  feed: r => `https://${r}.tumblr.com/rss`, web: r => `https://${r}.tumblr.com/`,
});
const pinterest = site('pinterest', 'Pinterest', ['https://www.pinterest.com/name/board', 'A public Pinterest board, or everything someone pins'], {
  match: s => { const m = s.match(/^https?:\/\/(?:[\w-]+\.)?pinterest\.(?:com(?:\.\w+)?|co\.uk|[a-z]{2})\/([\w.-]+)(?:\/([^/?#]+))?/i); return m && !/^(pin|search|ideas|today|login|_)$/i.test(m[1]) ? `${name(m[1])}|${m[2] && !/^_/.test(m[2]) ? decodeURIComponent(m[2]).replace(/\.rss$/, '') : ''}` : null; },
  feed: r => { const [u, b] = r.split('|'); return `https://www.pinterest.com/${u}/${b ? enc(b) : 'feed'}.rss`; }, web: r => { const [u, b] = r.split('|'); return `https://www.pinterest.com/${u}/${b ? enc(b) + '/' : ''}`; },
});
const flickrTag = site('flickr-tag', 'Flickr tag', ['https://www.flickr.com/photos/tags/capybara', 'Photos of anything on Flickr. Links to people and groups work too'], {
  match: s => { const m = s.match(/^https?:\/\/(?:www\.)?flickr\.com\/photos\/tags\/([\w,-]+)/i) || s.match(/^flickr:\s*([\w ,-]{2,60})$/i); return m && m[1].trim().replace(/[\s,]+/g, ',').toLowerCase(); },
  feed: r => `https://www.flickr.com/services/feeds/photos_public.gne?tags=${enc(r)}&tagmode=all&format=rss2`, web: r => `https://www.flickr.com/photos/tags/${r}`, called: r => `Flickr: ${r.replace(/,/g, ' ')}`,
});
const deviantart = site('deviantart', 'DeviantArt', ['https://www.deviantart.com/tag/cats', 'A DeviantArt tag or artist'], {
  match: s => { const m = s.match(/^https?:\/\/(?:www\.)?deviantart\.com\/(tag\/)?([\w-]+)(?:\/gallery.*)?\/?$/i); return m && !/^(search|topic|popular|join|about)$/i.test(m[2]) ? `${m[1] ? 'tag' : 'gallery'}|${name(m[2])}` : null; },
  feed: r => { const [k, v] = r.split('|'); return `https://backend.deviantart.com/rss.xml?type=deviation&q=${enc(k === 'tag' ? `tag:${v} sort:time` : `gallery:${v}`)}`; }, web: r => { const [k, v] = r.split('|'); return `https://www.deviantart.com/${k === 'tag' ? 'tag/' : ''}${v}`; }, called: r => { const [k, v] = r.split('|'); return k === 'tag' ? `DeviantArt: ${v}` : v; },
});
const artstation = site('artstation', 'ArtStation', ['https://www.artstation.com/name', 'An ArtStation artist'], {
  match: s => { const m = s.match(/^https?:\/\/(?:www\.)?artstation\.com\/([\w-]+)\/?$/i) || s.match(/^https?:\/\/([\w-]+)\.artstation\.com\/?$/i); return m && !/^(marketplace|learning|jobs|blogs|search|channels)$/i.test(m[1]) ? name(m[1].toLowerCase()) : null; },
  feed: r => `https://www.artstation.com/${r}.rss`, web: r => `https://www.artstation.com/${r}`,
});
const odysee = site('odysee', 'Odysee channel', ['https://odysee.com/@name:1', 'An Odysee video channel'], {
  match: s => { const m = s.match(/^https?:\/\/odysee\.com\/(@[\w.-]+:\w+)\/?$/i); return m && m[1]; },
  feed: r => `https://odysee.com/$/rss/${r}`, web: r => `https://odysee.com/${r}`,
});
export const rss = {
  type: 'rss', label: 'Website feed', last: true, help: ['https://xkcd.com', 'Any website with a feed: comics, blogs, WordPress, Substack, Medium, news and forums'],
  match: s => { const m = s.match(/^https:\/\/medium\.com\/(@?[\w.-]+)\/?$/i); return m ? `https://medium.com/feed/${m[1]}` : /^https:\/\/\S+$/i.test(s) ? s : /^([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/i.test(s) ? 'https://' + s : null; },
  async profile(ref) {
    const p = await open(ref), h = new URL(p.url).hostname.replace(/^www\./, ''), top = p.text.split(/<(?:item|entry)\b/i)[0];
    const web = entity(tag(top, 'link')).trim() || attrOf((top.match(/<link\b[^>]*>/gi) || []).find(l => /rel=["']alternate/i.test(l)) || '', 'href');
    return { ref: p.url, name: titleOf(p.text).slice(0, 80) || h, handle: h, url: /^https:/.test(web) ? web : `https://${h}/` };
  },
  posts: read,
};
export default [tumblr, pinterest, flickrTag, deviantart, artstation, odysee, rss];
