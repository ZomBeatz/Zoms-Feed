// Open collections with a public API: looping clips, picture boards, animals, art, space, jokes and comics.
// Most of them have no "newest". They hold thousands of pictures, and each check brings a few you haven't seen.
import * as net from '../net.mjs';
import { cut, enc, hash, name, picture, plain, post, ts, userError, video } from './common.mjs';

const some = (n, from) => { const all = new Set(); for (let i = 0; i < n * 6 && all.size < Math.min(n, from); i++) all.add(1 + Math.floor(Math.random() * from)); return [...all]; };
// Turns pages until there are enough posts nobody has seen. `page(n)` gives one page, or nothing at the end.
async function until(fresh, page, want = 20, most = 6) {
  const out = [];
  for (let n = 1; n <= most; n++) { const got = await page(n); if (!got?.length) break; out.push(...got.filter(p => !fresh || fresh(p.key))); if (out.length >= want) break; }
  return out;
}

// ---------------- Coub: short clips that loop, with sound ----------------
const coub = c => post({
  id: 'coub' + c.permalink, at: ts(c.created_at), text: cut(c.title, 200), nsfw: c.not_safe_for_work || c.age_restricted || c.age_restricted_by_admin, link: `https://coub.com/view/${c.permalink}`, score: c.likes_count, author: c.channel?.title,
  media: [video(c.file_versions?.share?.default || c.file_versions?.html5?.video?.med?.url, { w: c.dimensions?.big?.[0] || 0, h: c.dimensions?.big?.[1] || 0, alt: c.title, loop: true })],
});
const coubList = (path, fresh) => until(fresh, async n => (await net.json(`https://coub.com/api/v2/timeline/${path}page=${n}&per_page=25`)).coubs?.map(coub), 20, 3);
const coubTag = {
  type: 'coub-tag', label: 'Coub clips', likes: true, ageless: true, sorts: { hot: 'Popular', new: 'Newest' }, help: ['coub: cats', 'Short looping clips about something, from Coub'],
  match: s => { const m = s.match(/^https?:\/\/coub\.com\/tags\/([^/?#]+)/i) || s.match(/^coub:\s*(.{2,60})$/i); return m && decodeURIComponent(m[1]).trim().toLowerCase(); },
  profile: async t => { if (!(await net.json(`https://coub.com/api/v2/timeline/tag/${enc(t)}?per_page=1`)).coubs?.length) throw userError('Coub has nothing under that word.'); return { ref: t, name: `Coub: ${t}`, handle: `coub: ${t}`, url: `https://coub.com/tags/${enc(t)}` }; },
  posts: (t, { sort, fresh } = {}) => coubList(`tag/${enc(t)}?order_by=${sort === 'new' ? 'newest' : 'newest_popular'}&`, fresh),
};
const coubChannel = {
  type: 'coub', label: 'Coub channel', likes: true, ageless: true, help: null,
  match: s => { const m = s.match(/^https?:\/\/coub\.com\/([\w.-]+)\/?$/i); return m && !/^(view|tags|explore|hot|rising|best|login|dev)$/i.test(m[1]) ? name(m[1]) : null; },
  profile: async c => { const r = await net.json(`https://coub.com/api/v2/channels/${enc(c)}`); return { ref: r.permalink || c, name: r.title || c, handle: `coub.com/${c}`, url: `https://coub.com/${c}` }; },
  posts: (c, { fresh } = {}) => coubList(`channel/${enc(c)}?order_by=newest&`, fresh),
};

// ---------------- Are.na: picture boards people collect by hand ----------------
const arena = {
  type: 'arena', label: 'Are.na board', ageless: true, help: ['https://www.are.na/name/board', 'A public picture board on Are.na'],
  match: s => { const m = s.match(/^https?:\/\/(?:www\.)?are\.na\/([\w-]+)\/([\w-]+)\/?$/i); return m && !/^(block|settings|about|explore|search)$/i.test(m[1]) ? name(m[2]) : null; },
  async profile(ref) { const c = await net.json(`https://api.are.na/v2/channels/${enc(ref)}?per=1`); return { ref: c.slug || ref, name: c.title, handle: `are.na/${c.slug}`, url: `https://www.are.na/${c.user?.slug || 'channel'}/${c.slug}`, adult: !!c['nsfw?'], warn: c['nsfw?'] ? 'This board is marked adult.' : '' }; },
  posts: (ref, { fresh } = {}) => until(fresh, async n => (await net.json(`https://api.are.na/v2/channels/${enc(ref)}/contents?per=50&page=${n}&sort=position&direction=desc`)).contents?.filter(b => b.class === 'Image' || (b.class === 'Attachment' && /^(image|video)\//.test(b.attachment?.content_type || ''))).map(b => post({
    id: 'arena' + b.id, at: ts(b.connected_at || b.created_at), text: /^[\w-]+\.\w{3,4}$|^(img|screen ?shot|untitled|image)\b/i.test(b.title || '') ? plain(b.description) : [b.title, plain(b.description)].filter(Boolean).join('\n'), link: `https://www.are.na/block/${b.id}`,
    media: [b.class === 'Image' ? picture(b.image?.original?.url, { alt: b.title || '', backup: b.image?.display?.url }) : { ...picture(b.attachment.url), kind: b.attachment.content_type.split('/')[0] }],
  }))),
  find: async q => (await net.json(`https://api.are.na/v2/search/channels?q=${enc(q)}&per=6`)).channels.filter(c => c.length > 15).map(c => ({ input: `https://www.are.na/${c.user?.slug || 'channel'}/${c.slug}`, name: c.title, where: 'Are.na board', note: `${c.length.toLocaleString('en-US')} things collected by ${c.user?.username || 'someone'}`, size: c.length, adult: !!c['nsfw?'] })),
};

// ---------------- iNaturalist: animals and plants people have met ----------------
const WANT = '(id:!t,created_at:!t,place_guess:!t,faves_count:!t,taxon:(name:!t,preferred_common_name:!t),user:(login:!t,name:!t),photos:(url:!t,attribution:!t,original_dimensions:(width:!t,height:!t)))';
const wild = {
  type: 'inaturalist', label: 'Wild animals', likes: true, ageless: true, help: ['wild: capybara', 'Photos of an animal or plant people have met, from iNaturalist'],
  match: s => { const m = s.match(/^https?:\/\/(?:www\.)?inaturalist\.org\/taxa\/(\d+)/i) || s.match(/^wild:\s*([\p{L} '-]{2,60})$/iu); return m && m[1].trim().toLowerCase(); },
  async profile(ref) {
    const list = /^\d+$/.test(ref) ? (await net.json(`https://api.inaturalist.org/v1/taxa/${ref}`)).results : (await net.json(`https://api.inaturalist.org/v1/taxa?q=${enc(ref)}&is_active=true&per_page=20`)).results;
    const exact = x => [x.preferred_common_name, x.matched_term, x.name].some(n => n?.toLowerCase() === ref || n?.toLowerCase() === ref.replace(/s$/, '')), t = list?.find(x => exact(x) && x.observations_count > 20) || list?.find(exact) || list?.[0];
    if (!t) throw userError('iNaturalist has no animal or plant by that name.');
    const n = t.preferred_common_name || t.name; return { ref: String(t.id), name: n.replace(/^./, c => c.toUpperCase()), handle: `wild: ${n.toLowerCase()}`, url: `https://www.inaturalist.org/taxa/${t.id}` };
  },
  // Term 17 is "alive or dead", and 18 is "alive". Only photos their owners allow others to use.
  posts: (id, { fresh } = {}) => until(fresh, async n => (await net.json(`https://api.inaturalist.org/v2/observations?taxon_id=${id}&photos=true&photo_licensed=true&quality_grade=research&term_id=17&term_value_id=18&order_by=votes&per_page=40&page=${n}&fields=${enc(WANT)}`)).results?.map(o => post({
    id: 'inat' + o.id, at: ts(o.created_at), text: [o.taxon?.preferred_common_name || o.taxon?.name, o.place_guess].filter(Boolean).join('\n'), link: `https://www.inaturalist.org/observations/${o.id}`, score: o.faves_count, author: o.photos?.[0]?.attribution || o.user?.name || o.user?.login,
    media: (o.photos || []).slice(0, 3).map(p => picture(p.url?.replace(/\/square\./, '/large.'), { w: p.original_dimensions?.width || 0, h: p.original_dimensions?.height || 0, alt: o.taxon?.preferred_common_name || '' })),
  }))),
};

// ---------------- Openverse: free to use pictures of anything ----------------
const openverse = {
  type: 'openverse', label: 'Pictures of something', ageless: true, help: ['pictures: capybara', 'Free to use pictures of anything, from Openverse'],
  match: s => { const m = s.match(/^pictures?(?: of)?:\s*(.{2,60})$/i); return m && m[1].trim().toLowerCase(); },
  profile: async q => { if (!(await net.json(`https://api.openverse.org/v1/images/?q=${enc(q)}&page_size=1`)).results?.length) throw userError('No pictures found for that.'); return { ref: q, name: `Pictures: ${q}`, handle: `pictures: ${q}`, url: `https://openverse.org/search/?q=${enc(q)}` }; },
  posts: (q, { fresh } = {}) => until(fresh, async n => (await net.json(`https://api.openverse.org/v1/images/?q=${enc(q)}&page_size=20&page=${n}`)).results?.map(r => post({ id: 'openverse' + r.id, text: cut(r.title, 200), link: r.foreign_landing_url, author: r.creator, nsfw: r.mature, media: [picture(r.url, { w: r.width || 0, h: r.height || 0, alt: r.title || '', backup: r.thumbnail })] })), 20, 4),
};

// ---------------- Wikimedia Commons: photos from Wikipedia and its friends ----------------
const COMMONS = 'https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&prop=imageinfo&iiprop=url%7Csize%7Cextmetadata&iiurlwidth=1280&format=json&formatversion=2';
const commonsPage = async (q, n, size = 50) => {
  const ask = () => net.json(`${COMMONS}&gsrsearch=${enc(`${q} filetype:bitmap`)}&gsrlimit=${size}&gsroffset=${(n - 1) * size}`);
  let r = await ask(); if (r.error) { await new Promise(ok => setTimeout(ok, 4000)); r = await ask(); } // their search is often busy for a moment
  if (r.error) throw userError('Wikimedia Commons is busy right now. Zom’s Feed will try again later.', { status: 503 });
  return (r.query?.pages || []).sort((a, b) => a.index - b.index);
};
const commons = {
  type: 'commons', label: 'Wikimedia Commons', ageless: true, help: ['commons: capybara', 'Photos of anything from Wikimedia Commons, Wikipedia’s picture library'],
  match: s => { const m = s.match(/^(?:commons|wikimedia):\s*(.{2,60})$/i); return m && m[1].trim().toLowerCase(); },
  profile: async q => { if (!(await commonsPage(q, 1, 1).catch(e => { if (e.status === 503) return [0]; throw e; })).length) throw userError('Wikimedia Commons has no pictures of that.'); return { ref: q, name: `Commons: ${q}`, handle: `commons: ${q}`, url: `https://commons.wikimedia.org/w/index.php?search=${enc(q)}&ns6=1` }; },
  posts: (q, { fresh } = {}) => until(fresh, async n => (await commonsPage(q, n)).filter(p => p.imageinfo?.[0]).map(p => {
    const i = p.imageinfo[0], x = i.extmetadata || {}, title = p.title.replace(/^File:|\.\w+$/g, '').replace(/_/g, ' ');
    return post({ id: 'commons' + p.pageid, text: title, link: i.descriptionurl, author: cut([plain(x.Artist?.value), plain(x.LicenseShortName?.value)].filter(Boolean).join(', '), 80), media: [picture(i.thumburl || i.url, { w: i.thumbwidth || i.width || 0, h: i.thumbheight || i.height || 0, alt: cut(plain(x.ImageDescription?.value) || title, 300) })] });
  }), 20, 3),
};

// ---------------- museums: paintings and other art anyone may use ----------------
const museum = {
  type: 'museum', label: 'Museum art', ageless: true, help: ['art: cats', 'Art about something, from the Art Institute of Chicago and the Cleveland Museum of Art'],
  match: s => { const m = s.match(/^(?:art|paintings?|museum):\s*(.{2,60})$/i); return m && m[1].trim().toLowerCase(); },
  async profile(q) { if (!(await museum.posts(q)).length) throw userError('The museums have nothing about that.'); return { ref: q, name: `Art: ${q}`, handle: `art: ${q}`, url: `https://www.artic.edu/collection?q=${enc(q)}` }; },
  posts: (q, { fresh } = {}) => until(fresh, async n => {
    const [chicago, cleveland] = await Promise.allSettled([
      net.json(`https://api.artic.edu/api/v1/artworks/search?q=${enc(q)}&query[term][is_public_domain]=true&fields=id,title,image_id,artist_title,date_display,thumbnail&limit=30&page=${n}`),
      net.json(`https://openaccess-api.clevelandart.org/api/artworks/?q=${enc(q)}&has_image=1&cc0=1&limit=30&skip=${(n - 1) * 30}&fields=id,title,url,images,creators,creation_date`),
    ]);
    if (chicago.reason && cleveland.reason) throw chicago.reason;
    return [
      ...(chicago.value?.data || []).filter(d => d.image_id).map(d => post({ id: 'artic' + d.id, text: [d.title, d.date_display].filter(Boolean).join('\n'), link: `https://www.artic.edu/artworks/${d.id}`, author: d.artist_title || 'Art Institute of Chicago', media: [picture(`https://www.artic.edu/iiif/2/${d.image_id}/full/843,/0/default.jpg`, { w: 843, h: d.thumbnail?.width ? Math.round(843 * d.thumbnail.height / d.thumbnail.width) : 0, alt: cut(d.thumbnail?.alt_text || d.title, 300) })] })),
      ...(cleveland.value?.data || []).filter(d => d.images?.web?.url).map(d => post({ id: 'cma' + d.id, text: [d.title, d.creation_date].filter(Boolean).join('\n'), link: d.url, author: d.creators?.[0]?.description?.split(' (')[0] || 'Cleveland Museum of Art', media: [picture(d.images.web.url, { w: +d.images.web.width || 0, h: +d.images.web.height || 0, alt: d.title })] })),
    ];
  }, 20, 3),
};

// ---------------- NASA ----------------
const nasa = {
  type: 'nasa', label: 'NASA pictures', ageless: true, help: ['space: nebula', 'Space pictures from NASA'],
  match: s => { const m = s.match(/^(?:space|nasa):\s*(.{2,60})$/i); return m && m[1].trim().toLowerCase(); },
  profile: async q => { if (!(await net.json(`https://images-api.nasa.gov/search?q=${enc(q)}&media_type=image&page_size=1`)).collection?.items?.length) throw userError('NASA has no pictures of that.'); return { ref: q, name: `Space: ${q}`, handle: `space: ${q}`, url: `https://images.nasa.gov/search?q=${enc(q)}` }; },
  posts: (q, { fresh } = {}) => until(fresh, async n => (await net.json(`https://images-api.nasa.gov/search?q=${enc(q)}&media_type=image&page_size=50&page=${n}`)).collection?.items?.map(i => {
    const d = i.data?.[0] || {}, small = i.links?.find(l => l.rel === 'preview')?.href || i.links?.[0]?.href || '';
    return post({ id: 'nasa' + d.nasa_id, at: ts(d.date_created), text: cut(d.title, 200), link: `https://images.nasa.gov/details/${enc(d.nasa_id)}`, author: 'NASA', media: [picture(small.replace(/~thumb\./, '~medium.'), { alt: d.title || '', backup: small })] });
  })),
};

// ---------------- random animals ----------------
const CODES = '100 101 102 103 200 201 202 203 204 205 206 207 208 214 226 300 301 302 303 304 305 307 308 400 401 402 403 404 405 406 407 408 409 410 411 412 413 414 415 416 417 418 420 421 422 423 424 425 426 428 429 431 444 450 451 497 498 499 500 501 502 503 504 506 507 508 509 510 511 521 522 523 525 530 599'.split(' ');
const ANIMALS = {
  dogs: ['Random dogs', 'dog.ceo', 'https://dog.ceo/dog-api/', async () => (await net.json('https://dog.ceo/api/breeds/image/random/50')).message],
  cats: ['Random cats', 'cataas.com', 'https://cataas.com/', async () => { const all = await net.json('https://cataas.com/api/cats?limit=60&skip=' + Math.floor(Math.random() * 1200)); return all.map(c => 'https://cataas.com/cat/' + c.id); }],
  'funny cats': ['Funny cats', 'cataas.com', 'https://cataas.com/', async () => (await Promise.all(['funny', 'meme', 'gif'].map(t => net.json(`https://cataas.com/api/cats?limit=60&tags=${t}`)))).flat().sort(() => Math.random() - 0.5).map(c => 'https://cataas.com/cat/' + c.id)],
  foxes: ['Random foxes', 'randomfox.ca', 'https://randomfox.ca/', async () => some(30, 124).map(n => `https://randomfox.ca/images/${n}.jpg`)],
  ducks: ['Random ducks', 'random-d.uk', 'https://random-d.uk/', async () => { const l = await net.json('https://random-d.uk/api/v2/list'); return [...(l.images || []), ...(l.gifs || [])].sort(() => Math.random() - 0.5).map(f => 'https://random-d.uk/api/' + f); }],
  capybaras: ['Random capybaras', 'capy.lol', 'https://capy.lol/', async () => (await net.json('https://api.capy.lol/v1/capybaras?take=40&from=' + Math.floor(Math.random() * 600))).data.map(c => [c.url.replace(/^http:/, 'https:'), c.alt])],
  bunnies: ['Random bunnies', 'bunnies.io', 'https://www.bunnies.io/', async () => { const r = await net.json('https://api.bunnies.io/v2/loop/random/?media=mp4'), most = Math.max(150, +r.id || 0); return some(20, most).map(n => `https://bunnies.media/mp4/${n}.mp4`); }],
  'http cats': ['HTTP cats', 'http.cat', 'https://http.cat/', async () => CODES.map(n => [`https://http.cat/${n}.jpg`, `A cat acting out error ${n}`])],
};
const animals = {
  type: 'animals', label: 'Random animals', ageless: true, help: ['random: dogs', 'Random dogs, cats, funny cats, http cats, capybaras, bunnies, foxes or ducks'],
  match: s => { const m = s.match(/^random:?\s*(dogs?|cats?|funny cats?|http cats?|fox(?:es)?|ducks?|capybaras?|bunn(?:y|ies))$/i); return m && Object.keys(ANIMALS).find(k => k.startsWith(m[1].toLowerCase().replace(/(ies|es|s|y)$/, ''))); },
  profile: async k => ({ ref: k, name: ANIMALS[k][0], handle: `random: ${k}`, url: ANIMALS[k][2] }),
  posts: async (k, { fresh } = {}) => (await ANIMALS[k][3]()).map(x => [].concat(x)).map(([u, alt]) => post({ id: u, media: [(/\.mp4$/.test(u) ? video : picture)(u, { loop: true, alt: alt || ANIMALS[k][0].replace('Random ', '').replace(/^./, c => c.toUpperCase()) })], author: ANIMALS[k][1] })).filter(p => !fresh || fresh(p.key)),
};

// ---------------- jokes and xkcd ----------------
const jokes = {
  type: 'dadjokes', label: 'Dad jokes', ageless: true, help: ['dad jokes', 'Dad jokes on cards, from icanhazdadjoke'],
  match: s => /^(dad ?jokes?|https:\/\/icanhazdadjoke\.com\/?)$/i.test(s) ? 'all' : null,
  profile: async () => ({ ref: 'all', name: 'Dad jokes', handle: 'dad jokes', url: 'https://icanhazdadjoke.com/' }),
  posts: async (ref, { fresh } = {}) => {
    const first = await net.json('https://icanhazdadjoke.com/search?limit=30'), pages = some(3, first.total_pages || 20);
    return until(fresh, async n => pages[n - 1] && (await net.json(`https://icanhazdadjoke.com/search?limit=30&page=${pages[n - 1]}`)).results.map(j => post({ id: 'dadjoke' + j.id, text: j.joke, link: `https://icanhazdadjoke.com/j/${j.id}`, media: [picture(`https://icanhazdadjoke.com/j/${j.id}.png`, { alt: j.joke })] })), 15, 3);
  },
};
const xkcd = {
  type: 'xkcd', label: 'xkcd archive', ageless: true, help: ['random: xkcd', 'A few old xkcd comics each time, from all of them'],
  match: s => /^(random:?\s*xkcd|xkcd archive)$/i.test(s) ? 'all' : null,
  profile: async () => ({ ref: 'all', name: 'xkcd archive', handle: 'random: xkcd', url: 'https://xkcd.com/archive/' }),
  async posts(ref, { fresh } = {}) {
    const last = (await net.json('https://xkcd.com/info.0.json')).num, out = [];
    for (const n of some(40, last).filter(n => n !== 404 && (!fresh || fresh(hash('xkcd' + n)))).slice(0, 12)) {
      try { const c = await net.json(`https://xkcd.com/${n}/info.0.json`); out.push(post({ id: 'xkcd' + n, at: 0, text: `${c.title}\n${c.alt}`, link: `https://xkcd.com/${n}/`, author: `xkcd ${n}`, media: [picture(c.img, { alt: c.alt })] })); } catch (e) { if (e.net) throw e; }
    }
    return out;
  },
};

export default [coubTag, coubChannel, arena, wild, openverse, commons, museum, nasa, xkcd, animals, jokes];
