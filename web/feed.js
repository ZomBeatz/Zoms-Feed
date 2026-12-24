// One person's feed, one meme at a time, full screen.
// Swipe left or up for the next one, right or down for the one before. Double-tap to save, tap to zoom.
// Videos and GIFs play on their own. With profiles to swap between, a live filter, a grid, a menu to
// hide or send things, and TV mode.
(() => {
  const { $, esc, api, say, ic } = ZB;             // the phone app adds a few things of its own: check, busy, tools and phone
  const token = location.pathname.split('/').pop(), URL_ = '/api/feed/' + token;
  document.head.insertAdjacentHTML('beforeend', `<link rel="manifest" href="/f/${encodeURIComponent(token)}/manifest.webmanifest">`);
  const store = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(`zf-${k}-${token}`)); localStorage.setItem(`zf-${k}-${token}`, JSON.stringify(v)); } catch {} };
  const blank = () => ({ q: '', src: [], kind: 'all', order: '', unseen: false });
  const seen = new Set(store('seen') || []);   // everything looked at, ever
  let before = null;                           // what was already seen when this visit started, so the order holds still
  let F = null, list = [], at = 0, pic = 0, view = 'new', grid = false, filter = { ...blank(), ...(store('filter') || {}) };
  let muted = true, playing = false, timer = null, watchdog = null, wake = null, moving = null, shownMax = 60, told = false, unsent = [], sending = null, typing = null, leftAt = 0;
  let draft = null;                            // the profile being made or changed
  const places = new Map();                    // where you were in each profile, for when you swap back
  const revealed = new Set(), seed = Math.random();
  const P = () => F.prefs, still = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
  const speed = () => Math.max(3, store('speed') || P().autoplay || 8);
  const I = {
    prev: ic('<path d="M15 18l-6-6 6-6"/>'), next: ic('<path d="M9 18l6-6-6-6"/>'), x: ic('<path d="M18 6 6 18M6 6l12 12"/>'),
    filter: ic('<path d="M3 5h18M6 12h12M10 19h4"/>'), more: ic('<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'),
    full: ic('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'), play: ZB.playIcon, pause: ic('<path d="M7 4v16M17 4v16"/>'),
    grid: ic('<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>'),
    plus: ic('<path d="M12 5v14M5 12h14"/>'), up: ic('<path d="M12 19V5M6 11l6-6 6 6"/>'), check: ic('<path d="M20 6 9 17l-5-5"/>'),
    one: ic('<rect x="5" y="4" width="14" height="16" rx="2"/>'),
    sound: ic('<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>'), mute: ic('<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M22 9l-6 6M16 9l6 6"/>'),
    gear: ic('<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'), zoom: ic('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.5-4.5M11 8v6M8 11h6"/>'),
  };

  // ---- getting the feed ----
  async function load(keepPlace) {
    let next;
    try { next = await api(URL_ + (F?.tag ? '?have=' + F.tag : '')); if (next.same) { if (keepPlace) return; next = F; } }
    catch (e) {
      if (keepPlace && F) { if (e.status === 410) { F = null; } else return false; } // a hiccup: keep showing what's here
      $('.tabs').innerHTML = $('#tools').innerHTML = frame.row = '';
      $('#main').innerHTML = `<div class="empty">${ZB.nothing}<h2>${e.status === 410 ? 'This feed link doesn’t work anymore' : 'Can’t open your feed'}</h2><p>${esc(e.message)}</p>${e.status === 410 ? '' : '<button type="button" class="go" data-a="again">Try again</button>'}</div>`;
      if (e.offline) setTimeout(() => load(), 15e3);
      return;
    }
    const first = !F, cur = list[at], kept = keepPlace ? passed() : []; F = next;
    for (const x of F.items) if (x.seen) seen.add(x.id); else if (seen.has(x.id)) { unsent.push(x.id); sending ||= setTimeout(report, 4000); } // seen here, but the server hasn't heard
    before ||= new Set(seen);
    if (first) { const s = store('sound'); muted = !(s ?? P().sound); if (P().autoplay) { playing = true; keepAwake(); awake(); } }
    if (!P().filters) filter = blank();
    if (!F.closed && settle() && keepPlace && !first) return enter(); // the profile you were in is gone
    if (first && !F.closed) { putHash(); trim(); }
    if (grid && keepPlace && !F.closed) return frame(); // nothing moves while someone's looking through the grid
    build(kept);
    if (!keepPlace || F.closed) return draw();
    // Keep showing the same meme, without starting its video over. New ones come right after it.
    if (backTo(kept, cur?.id)) return frame();
    if (document.activeElement?.closest('#ask') || (!cur && at >= list.length)) frame(); else draw();
  }
  // Tells the server what's been seen, a few at a time, so every device agrees.
  function report() {
    clearTimeout(sending); sending = null; if (!unsent.length) return;
    const ids = unsent; unsent = [];
    api(URL_ + '/seen', { ids: ids.slice(-3000) }, { keepalive: ids.length < 1000 }).catch(() => { unsent.push(...ids); });
  }
  function markSeen(x) { if (!x || seen.has(x.id)) return; seen.add(x.id); unsent.push(x.id); store('seen', [...seen].slice(-3000)); sending ||= setTimeout(report, 4000); }

  // ---- profiles: each one shows only its own sources, and keeps your place while you're in another ----
  const profile = (v = view) => F.profiles.find(p => 'p-' + p.id === v);
  const inside = (p, x) => p.src.includes(x.src) || (p.sent && (!x.src || !!x.from));
  const itemsIn = (v = view) => { const p = profile(v); return v === 'saved' ? F.items.filter(x => x.saved) : p ? F.items.filter(x => inside(p, x)) : F.items; };
  const sourcesIn = () => { const has = new Set(itemsIn().map(x => x.src)); return F.sources.filter(s => has.has(s.id)); };
  const tabs = () => [...(P().all || !F.profiles.length ? [['new', F.profiles.length ? 'Everything' : 'Feed']] : []), ...F.profiles.map(p => ['p-' + p.id, p.name])];
  const unseenIn = v => itemsIn(v).filter(x => !seen.has(x.id)).length;
  const there = v => v === 'saved' ? P().save : tabs().some(([t]) => t === v);
  const passed = () => list.slice(0, at + 1).map(x => x.id);
  // Goes back to the one you were on, or if it's gone, to the first one after those you've passed.
  function backTo(kept, id) { const i = id ? list.findIndex(x => x.id === id) : -1; at = i >= 0 ? i : kept.filter(k => list.some(x => x.id === k)).length; return i >= 0; }
  // The address says which one is open, so it can be linked to. Without one, it's the last one used here.
  const pickView = () => { view = location.hash.slice(1) || store('profile') || 'new'; };
  function putHash() {
    const put = () => { if (location.hash !== '#' + view) history.replaceState(history.state, '', '#' + view); };
    sheet.open ? addEventListener('popstate', put, { once: true }) : put(); // an open window has its own step in the history
  }
  // A filter on a source that isn't in this profile would leave nothing to see.
  const trim = () => { const has = sourcesIn(); filter.src = filter.src.filter(id => has.some(s => s.id === id)); };
  function settle() { if (there(view)) return false; view = tabs()[0][0]; putHash(); return true; }
  function swap(v) {
    if (!F || F.closed || v === view || !there(v)) return;
    places.set(view, { kept: passed(), id: list[at]?.id, pic }); view = v; enter();
  }
  function enter() {
    const spot = view !== 'saved' && places.get(view) || { kept: [] };
    if (view !== 'saved') store('profile', view);
    putHash();
    trim(); before = new Set(seen); shownMax = 60; at = 0; build(spot.kept); pic = backTo(spot.kept, spot.id) ? spot.pic : 0; draw();
    $('.tabs [aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
    if (document.fullscreenElement) say(tabs().find(([t]) => t === view)?.[1] || 'Saved');
  }

  // ---- the live filter and the order ----
  const filtering = () => !!(filter.q || filter.src.length || filter.kind !== 'all' || filter.unseen || filter.order);
  function matches(x) {
    if (filter.src.length && !filter.src.includes(x.src)) return false;
    if (filter.kind === 'image' && x.kind !== 'image') return false;
    if (filter.kind === 'moving' && x.kind === 'image') return false;
    if (filter.unseen && before.has(x.id)) return false;
    if (filter.q.trim()) { // every word has to be there, in any order
      const all = `${x.text} ${x.who} ${x.author} ${x.from} ${x.note} ${x.media.map(m => m.alt).join(' ')}`.toLowerCase();
      if (!filter.q.toLowerCase().trim().split(/\s+/).every(w => all.includes(w))) return false;
    }
    return true;
  }
  const rand = id => { let h = Math.floor(seed * 1e9); for (const c of id + 'x') h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h; };
  const turns = items => { const piles = new Map(); for (const x of items) piles.has(x.src) ? piles.get(x.src).push(x) : piles.set(x.src, [x]); const out = []; for (let i = 0; out.length < items.length; i++) for (const p of piles.values()) if (p[i]) out.push(p[i]); return out; };
  const ORDER = {
    newest: a => a.sort((x, y) => y.at - x.at), top: a => a.sort((x, y) => y.score - x.score), shuffle: a => a.sort((x, y) => rand(x.id) - rand(y.id)),
    story: a => a.sort((x, y) => x.at - y.at),
    mix: a => { const sent = a.filter(x => x.from); return [...sent, ...turns(a.filter(x => !x.from).sort((x, y) => y.at - x.at))]; }, // what someone sent you comes first
  };
  // `kept` holds the ones already passed on this visit, which stay where they are.
  function build(kept = []) {
    const all = itemsIn().filter(matches), by = new Map(all.map(x => [x.id, x]));
    const head = kept.map(id => by.get(id)).filter(Boolean), had = new Set(head), items = all.filter(x => !had.has(x));
    if (view === 'saved' && !filter.order) list = [...head, ...items.sort((a, b) => b.savedAt - a.savedAt)];
    // New ones first, then the ones from before, newest first.
    else { const o = ORDER[filter.order || profile()?.order || P().order] || ORDER.mix; list = [...head, ...o(items.filter(x => !before.has(x.id))), ...(filter.order ? o : ORDER.newest)(items.filter(x => before.has(x.id)))]; }
    at = Math.max(0, Math.min(at, list.length));
  }

  // ---- drawing ----
  function frame() {  // everything around the meme
    document.title = `${!F.closed && profile() ? profile().name + ' · ' : ''}${F.name === 'You' ? 'Your' : F.name + '’s'} feed · Zom’s Feed`;
    $('#banner').innerHTML = F.demo ? '<div class="banner"><div><p><b>Live demo.</b> Try anything. It’s made-up data and goes away when the demo stops.</p></div></div>' : '';
    if (F.closed) return;
    const x = list[at], end = !x;
    const row = [...tabs(), ...(P().save ? [['saved', 'Saved']] : [])].map(([v, l]) => { const n = v === 'saved' ? 0 : unseenIn(v); return `<a href="#${esc(v)}" data-a="tab" data-v="${esc(v)}" ${view === v ? 'aria-current="page"' : ''}>${esc(l)}${n ? ` <span class="pill num">${n}</span>` : ''}</a>`; }).join('')
      + (P().profiles && F.follows.length ? `<button type="button" class="ghost plus" data-a="profiles" title="Profiles" aria-label="${F.profiles.length ? 'Profiles' : 'Make a profile'}">${I.plus}${F.profiles.length ? '' : '<span>Profile</span>'}</button>` : '');
    if (row !== frame.row) $('.tabs').innerHTML = frame.row = row;
    $('#tools').innerHTML = `${P().filters ? `<button type="button" class="ghost tool ${filtering() ? 'on' : ''}" data-a="filter" aria-label="Live filter${filtering() ? ', on' : ''}" title="Filter">${I.filter}<span class="tool-l">Filter${filtering() ? ' on' : ''}</span></button>` : ''}
      <button type="button" class="ghost tool ${grid ? 'on' : ''}" data-a="grid" aria-label="${grid ? 'One at a time' : 'See them all'}" title="${grid ? 'One at a time' : 'See them all'}">${grid ? I.one : I.grid}</button>
      ${document.fullscreenEnabled ? `<button type="button" class="ghost tool" data-a="full" aria-label="Full screen" title="Full screen">${I.full}</button>` : ''}
      <button type="button" class="ghost tool" data-a="options" aria-label="Options and shortcuts" title="Options and shortcuts">${I.gear}</button>${ZB.tools || ''}`;
    if (grid || !$('.play')) return;
    $('#count').innerHTML = `${end ? '' : `${at + 1} of ${list.length}`}${filtering() ? `${end ? '' : ' · '}<button type="button" class="linkish" data-a="clear">filtered from ${itemsIn().length}, clear</button>` : ''}`;
    $('#day').textContent = x ? (x.day === F.today ? 'Today' : ZB.dayName(x.day)) : '';
    $('#fill').style.width = list.length ? `${Math.min(100, ((at + (end ? 0 : 1)) / list.length) * 100)}%` : '0';
    $('#ctl').innerHTML = `<button type="button" class="ghost" data-a="prev" ${at === 0 && pic === 0 ? 'disabled' : ''} aria-label="Previous">${I.prev}</button>
      ${P().autoplay || playing ? `<button type="button" class="ghost" data-a="playpause" aria-label="${playing ? 'Pause' : 'Play'}">${playing ? I.pause : I.play}</button>` : ''}
      ${x && x.media.some(m => m.kind === 'video') ? `<button type="button" class="ghost" data-a="sound" aria-label="${muted ? 'Turn sound on' : 'Turn sound off'}">${muted ? I.mute : I.sound}</button>` : ''}
      ${x && P().save ? `<button type="button" class="heart big" data-a="heart" aria-pressed="${x.saved}" aria-label="Save">${ZB.heart}</button>` : ''}
      ${x ? `<button type="button" class="ghost" data-a="more" aria-label="More">${I.more}</button>` : ''}
      <button type="button" class="ghost" data-a="next" ${end ? 'disabled' : ''} aria-label="Next">${I.next}</button>`;
  }
  function draw() {
    clearTimeout(moving); moving = null;
    if (F.closed) {
      frame(); stopTV(); $('.tabs').innerHTML = $('#tools').innerHTML = frame.row = '';
      $('#main').innerHTML = `<div class="empty">${ZB.nothing}<h2>Resting until ${esc(F.closed)}</h2><p>Your feed is closed for now. See you later.</p></div>`;
      return;
    }
    if (grid) { stopTV(); $('#main').innerHTML = gridHtml(); return frame(); }
    const x = list[at]; markSeen(x);
    $('#main').innerHTML = `<div class="play"><div class="play-top"><span class="num" id="count"></span><span id="day"></span></div>
      <div class="play-bar" aria-hidden="true"><span id="fill"></span></div>${playing && x ? '<div class="tick" aria-hidden="true"><span id="tick"></span></div>' : ''}
      <div class="deck" id="deck">${x ? slide(x) : finish()}</div><div class="play-ctl" id="ctl"></div></div>`;
    frame(); preload(); if (x) { gestures($('#slide')); show(pic); }
  }
  const hiddenNow = x => x.nsfw && P().blur !== false && !revealed.has(x.id);
  function slide(x) {
    const n = x.media.length, cap = P().captions && x.text && !ZB.strip(x.media[0]);
    return `<article class="slide" id="slide"><div class="stagebox ${hiddenNow(x) ? 'blur' : ''}" id="stage"></div>
      ${n > 1 ? `<span class="many num" id="many"></span><div class="dots" id="dots">${x.media.map((_, i) => `<button type="button" data-a="pic" data-v="${i}" aria-label="Picture ${i + 1} of ${n}"></button>`).join('')}</div>` : ''}
      ${hiddenNow(x) ? '<button type="button" class="veil" data-a="reveal"><b>Sensitive</b><span>Tap to show</span></button>' : ''}
      <div class="burst" aria-hidden="true">${ZB.heart}</div>
      ${cap || x.who || x.from ? `<div class="slide-cap" id="cap">${x.from ? `<p class="from">Sent by ${esc(x.from)}${x.note ? `: <span class="note">“${esc(x.note)}”</span>` : ''}</p>` : ''}${cap ? `<p class="words">${esc(x.text)}</p>` : ''}${x.who ? `<p class="hint">${esc(x.who)}${x.author && x.author !== x.who ? ' · ' + esc(x.author) : ''}</p>` : ''}</div>` : ''}</article>`;
  }
  // Shows one picture or video of the current post, and starts it.
  function show(i) {
    const x = list[at], box = $('#stage'); if (!x || !box) return;
    pic = Math.max(0, Math.min(i, x.media.length - 1)); const m = x.media[pic];
    clearTimeout(watchdog);
    panning = 0;
    if (m.kind === 'video') {
      box.innerHTML = `<video src="${esc(m.src)}" ${playing ? '' : 'loop'} playsinline preload="auto" aria-label="${esc(m.alt || 'Video')}"></video><div class="scrub" id="scrub" aria-hidden="true"><span></span></div><span class="paused" hidden>${I.play}</span>`;
      const v = $('video', box); v.muted = muted; watch(v); if (!hiddenNow(x)) start(v);
    } else if (ZB.strip(m)) box.innerHTML = `<p class="wordy ${m.alt.length > 140 ? 'long' : ''}">${esc(m.alt)}</p>`;
    else {
      box.innerHTML = `<img src="${esc(m.src)}" alt="${esc(m.alt)}" ${m.w ? `width="${+m.w}" height="${+m.h}"` : ''} draggable="false">`;
      const im = $('img', box), tall = () => { if (im.naturalHeight <= im.naturalWidth * 2 || im.naturalHeight <= box.clientHeight * 1.3) return; if (playing && !still()) pan(im, box); else if (!$('.tall', box)) box.insertAdjacentHTML('beforeend', `<button type="button" class="tall" data-a="zoom">${I.zoom}Tall one. Tap to read</button>`); };
      if (playing) box.insertAdjacentHTML('beforeend', `<img class="backdrop" src="${esc(m.src)}" alt="">`);
      im.complete ? tall() : im.onload = tall;
      im.onerror = () => broken(box, 'This picture is missing.');
    }
    const dots = $('#dots'); if (dots) { [...dots.children].forEach((d, k) => d.setAttribute('aria-current', k === pic)); $('#many').textContent = `${pic + 1}/${x.media.length}`; }
    const prev = $('[data-a=prev]'); if (prev) prev.disabled = at === 0 && pic === 0;
    schedule();
  }
  // Nobody taps a TV to read a tall comic. In TV mode it fills the width and slides past, top to bottom.
  let panning = 0;                     // seconds this one needs, when it's longer than usual
  function pan(im, box) {
    box.classList.add('pan'); const far = im.clientHeight - box.clientHeight; if (far < 20) return;
    const secs = Math.min(90, speed() * far / box.clientHeight), rest = 1.5;
    im.style.transition = `transform ${secs}s linear ${rest}s`; void im.offsetHeight; im.style.transform = `translateY(${-far}px)`;
    panning = secs + rest * 2; schedule();
  }
  const broken = (box, why) => { box.innerHTML = `<div class="broken"><p>${why}</p></div>`; if (playing) { clearTimeout(timer); timer = setTimeout(step, 1500); } };
  function start(v) {
    v.play().catch(e => {
      // Browsers refuse sound until you've touched the page. Play quietly instead, and show it.
      if (e.name === 'NotAllowedError' && !v.muted) { v.muted = muted = true; frame(); v.play().catch(() => {}); }
    });
  }
  function watch(v) {
    const bar = $('#scrub span'), box = v.parentElement, mark = $('.paused', box); let drag = false;
    v.ontimeupdate = () => { if (!drag && v.duration) bar.style.width = `${v.currentTime / v.duration * 100}%`; alive(); };
    v.onpause = () => { if (!v.ended && !document.hidden) mark.hidden = false; }; v.onplay = () => { mark.hidden = true; };
    v.onended = () => { if (playing) step(); };
    v.onerror = () => broken(box, 'This video can’t play in this browser.');
    const alive = () => { clearTimeout(watchdog); if (playing) watchdog = setTimeout(step, 12e3); }; alive(); // a stuck video never holds up the TV
    const s = $('#scrub'), to = e => { const r = s.getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); if (v.duration) { v.currentTime = f * v.duration; bar.style.width = f * 100 + '%'; } };
    s.onpointerdown = e => { e.stopPropagation(); drag = true; s.setPointerCapture(e.pointerId); to(e); }; s.onpointermove = e => { if (drag) to(e); }; s.onpointerup = s.onpointercancel = () => { drag = false; };
  }
  function finish() {
    const open = F.mode === 'open' && F.left === null, saved = view === 'saved', f = filtering(), p = profile();
    const others = f || saved ? [] : tabs().map(([v, l]) => [v, l, v === view ? 0 : unseenIn(v)]).filter(([, , n]) => n).slice(0, 5);
    const title = saved ? (list.length ? 'That’s all your saved ones' : f ? 'Nothing matches the filter' : 'Nothing saved yet') : f && !list.length ? 'Nothing matches the filter' : !list.length ? (ZB.busy?.() ? 'Getting your memes' : p ? `Nothing in ${esc(p.name)} right now` : 'Nothing here yet') : f ? 'That’s all that matches' : open ? 'You’re all caught up' : 'That’s everything for today';
    const sub = f ? 'Change the filter to see more.' : saved ? (list.length ? '' : 'Double-tap a picture to keep it here.') : !list.length ? (ZB.busy?.() ? 'They show up here as they come in.' : p && P().profiles ? 'Check back later, or put more sources in it.' : 'Check back later.') : open ? 'No ads, no algorithm, no bottomless scroll.' : 'More tomorrow.';
    return `<div class="fin">${ZB.nothing}<h2>${title}</h2>${sub ? `<p>${sub}</p>` : ''}
      <div class="row">${f ? '<button type="button" class="go" data-a="clear">Clear the filter</button>' : ''}${list.length ? '<button type="button" data-a="top">Back to the first one</button>' : ''}${!saved && open ? '<button type="button" data-a="refresh">Look for new ones</button>' : ''}${p && !list.length && !f && P().profiles ? `<button type="button" data-a="editprof" data-v="${esc(p.id)}">Change this profile</button>` : ''}${saved && P().links && F.items.some(x => x.saved) ? `<a class="btn" href="${URL_}/saved.zip" download>Download them all</a>` : ''}</div>
      ${others.length ? `<div class="more-in"><p class="hint">Still new for you in</p><div class="chips">${others.map(([v, l, n]) => `<button type="button" class="chip" data-a="tab" data-v="${esc(v)}">${esc(l)} <span class="num dim">${n}</span></button>`).join('')}</div></div>` : ''}
      ${saved || !P().ask ? '' : '<form id="ask"><input name="what" maxlength="100" placeholder="Want something added?" aria-label="Ask for something to be added" autocomplete="off" required><button class="go">Ask</button></form>'}</div>`;
  }
  function gridHtml() {
    if (!list.length) return `<div class="play"><div class="deck">${finish()}</div></div>`;
    return `<div class="gridpad"><div class="row"><p class="hint num grow">${ZB.plural(list.length, 'meme')}${filtering() ? ', filtered. <button type="button" class="linkish" data-a="clear">Clear</button>' : ''}</p>${view === 'saved' && P().links ? `<a class="btn" href="${URL_}/saved.zip" download>Download all</a>` : ''}</div>
      <div class="wall">${list.slice(0, shownMax).map((x, i) => `<button type="button" class="cell ${seen.has(x.id) ? 'old' : ''} ${hiddenNow(x) ? 'blur' : ''}" data-a="jump" data-v="${i}" aria-label="${esc((x.text || x.media[0]?.alt || 'Meme').slice(0, 80))}">${ZB.thumb(x.media[0], '')}${x.media.length > 1 ? `<span class="many num">${x.media.length}</span>` : ''}${x.saved ? `<span class="kept">${ZB.heart}</span>` : ''}</button>`).join('')}</div>
      ${list.length > shownMax ? '<div class="row center"><button type="button" data-a="showmore">Show more</button></div>' : ''}</div>`;
  }
  function preload() { for (const x of list.slice(at + 1, at + 4)) for (const m of x.media.slice(0, 2)) if (m.kind !== 'video') { const im = new Image(); im.decoding = 'async'; im.src = m.src; } else if (x === list[at + 1]) { const v = document.createElement('video'); v.preload = 'auto'; v.muted = true; v.src = m.src; preload.v = v; } }

  // ---- windows that slide up ----
  const sheet = $('#sheet'), reader = $('#reader');
  const head = t => `<div class="row"><h3 class="grow">${t}</h3><button type="button" class="ghost" data-a="close" aria-label="Close">${I.x}</button></div>`;
  function moreSheet() {
    const x = list[at], src = F.sources.find(s => s.id === x.src && x.src); if (!x) return;
    const out = P().links, sort = src && P().profiles && F.follows.some(c => c.id === src.id) ? F.profiles : [];
    ZB.open(sheet, `${head('This meme')}
      ${F.friends.length ? `<div><h4>Send it to</h4><input id="note" class="note-in" maxlength="100" placeholder="Add a note, if you like" aria-label="A note to send with it" autocomplete="off"><div class="chips">${F.friends.map(f => `<button type="button" class="chip" data-a="sendto" data-v="${esc(f.id)}">${esc(f.name)}</button>`).join('')}</div></div>` : ''}
      ${sort.length ? `<div><h4>Profiles with ${esc(src.name)}</h4><div class="chips">${sort.map(p => `<button type="button" class="chip" data-a="putin" data-v="${esc(p.id)}" data-src="${esc(src.id)}" aria-pressed="${p.src.includes(src.id)}">${esc(p.name)}</button>`).join('')}</div></div>` : ''}
      ${P().hide ? `<button type="button" data-a="hide">Hide this one</button>${src ? `<button type="button" data-a="mutesrc">Hide everything from ${esc(src.name)}</button>` : ''}` : ''}
      ${ZB.strip(x.media[pic]) ? '' : `<button type="button" data-a="zoom">${x.media[pic]?.kind === 'video' ? 'Back to the start' : 'Zoom in'}</button>`}
      ${x.link ? `<a class="btn" href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">Open the original</a>` : ''}
      ${out && navigator.share ? '<button type="button" data-a="share">Share…</button>' : ''}
      ${out && x.link ? '<button type="button" data-a="copylink">Copy its link</button>' : ''}
      ${out ? `<a class="btn" href="${esc(x.media[pic]?.src)}" download>Download it</a>` : ''}
      ${x.score ? `<p class="hint num">${ZB.plural(x.score, 'like')} where it was posted${x.posted ? `, ${ZB.ago(x.posted)}` : ''}.</p>` : ''}`);
  }
  function filterSheet() {
    ZB.open(sheet, `<div class="row"><h3 class="grow">Live filter</h3><span class="hint num" id="fcount"></span><button type="button" class="ghost" data-a="close" aria-label="Close">${I.x}</button></div>
      <input id="fq" type="search" placeholder="Search words in posts" value="${esc(filter.q)}" aria-label="Search" autocomplete="off" enterkeyhint="search"><div id="fopts" class="stackv"></div>`);
    filterParts();
  }
  function filterParts() {
    if (!$('#fopts')) return;
    const seg = (label, act, cur, opts) => `<div><h4>${label}</h4><div class="seg" role="group" aria-label="${label}">${opts.map(([v, l]) => `<button type="button" data-a="${act}" data-v="${v}" aria-pressed="${cur === v}">${l}</button>`).join('')}</div></div>`;
    const all = itemsIn(), from = sourcesIn(); $('#fcount').textContent = `${list.length} of ${all.length}`;
    $('#fopts').innerHTML = `${from.length > 1 ? `<div><h4>From</h4><div class="chips">${from.map(s => `<button type="button" class="chip" data-a="fsrc" data-id="${esc(s.id)}" aria-pressed="${filter.src.includes(s.id)}">${esc(s.name)} <span class="num dim">${all.filter(i => i.src === s.id).length}</span></button>`).join('')}</div>${P().profiles && filter.src.some(id => F.follows.some(c => c.id === id)) ? '<button type="button" class="linkish gap" data-a="filterprof">Save these as a profile</button>' : ''}</div>` : ''}
      ${seg('Kind', 'fkind', filter.kind, [['all', 'Everything'], ['image', 'Pictures'], ['moving', 'GIFs and videos']])}
      ${seg('Order', 'forder', filter.order, [['', 'Usual'], ['mix', 'Mixed'], ['newest', 'Newest'], ['top', 'Most liked'], ['shuffle', 'Shuffle']])}
      <label class="opt"><input type="checkbox" id="funseen" ${filter.unseen ? 'checked' : ''}><span>Only ones I haven’t seen</span></label>
      <div class="row"><button type="button" class="go" data-a="close">Show ${list.length}</button><button type="button" class="ghost" data-a="clear">Clear</button></div>`;
  }
  function profilesSheet() {
    if (!F.profiles.length) return editProfile();
    ZB.open(sheet, `${head('Profiles')}
      <p class="hint">Each one follows its own sources. Swap with the tabs at the top${ZB.phone ? '' : ', or with the number keys'}.</p>
      <div class="plist">${F.profiles.map((p, i) => `<div class="row"><button type="button" class="grow" data-a="tab" data-v="p-${esc(p.id)}"><b>${esc(p.name)}</b><span class="hint num">${[p.src.length && ZB.plural(p.src.length, 'source'), p.sent && 'sent to you'].filter(Boolean).join(', ') || 'Empty'}</span></button>
        ${i ? `<button type="button" class="ghost" data-a="profup" data-v="${esc(p.id)}" data-to="${i - 1}" aria-label="Move ${esc(p.name)} up" title="Move up">${I.up}</button>` : ''}<button type="button" data-a="editprof" data-v="${esc(p.id)}" aria-label="Change ${esc(p.name)}">Change</button></div>`).join('')}</div>
      <label class="opt"><input type="checkbox" id="showall" ${P().all ? 'checked' : ''}><span>Show Everything too</span></label>
      <button type="button" class="go" data-a="editprof">${I.plus}New profile</button>`);
  }
  function editProfile(id, from = {}) {
    const p = F.profiles.find(q => q.id === id); draft = { id: p?.id, src: new Set(p?.src || from.src || []) };
    ZB.open(sheet, `${head(p ? 'Change profile' : 'New profile')}
      ${F.profiles.length ? '' : '<p class="hint">A profile is a feed with only the sources you pick, like just the cats, or something calm for work. You can make several and swap between them.</p>'}
      <form id="prof" class="stackv"><label>Name<input name="name" maxlength="24" value="${esc(p?.name || '')}" placeholder="Cats" autocomplete="off" required></label>
        <div><h4>What’s in it</h4><div class="chips">${[...F.follows].sort((a, b) => a.name.localeCompare(b.name)).map(c => `<button type="button" class="chip" data-a="profsrc" data-v="${esc(c.id)}" aria-pressed="${draft.src.has(c.id)}" title="${esc(c.kind)}">${esc(c.name)}</button>`).join('')}</div></div>
        <label class="opt"><input type="checkbox" name="sent" ${p?.sent ? 'checked' : ''}><span>What people send me</span></label>
        <label>Order<select name="order">${ZB.ORDERS.map(([v, l]) => `<option value="${v}" ${(p?.order || '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <div class="row"><button class="go">${p ? 'Save' : 'Make profile'}</button><span class="grow"></span>${p ? '<button type="button" class="ghost bad" data-a="delprof">Delete</button>' : ''}</div></form>`);
    if (!p) $('#prof input').focus();
  }
  // Sends a change to a profile, then brings the feed up to date with it.
  async function setProfile(b) {
    try { const r = await api(URL_ + '/profile', b); await load(true); if (grid) { build(passed()); draw(); } return r; } catch (e) { say(e.message); return null; }
  }
  function optionsSheet() {
    const th = ZB.theme(), sp = speed();
    ZB.open(sheet, `${head('Options on this device')}
      <div><h4>Theme</h4><div class="seg" role="group" aria-label="Theme">${[['auto', 'Match my device'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => `<button type="button" data-a="theme" data-v="${v}" aria-pressed="${th === v}">${l}</button>`).join('')}</div></div>
      <div><h4>TV mode</h4><div class="row"><button type="button" data-a="playpause">${playing ? I.pause + 'Stop' : I.play + 'Play by itself'}</button><label class="inline">Seconds each<input type="number" id="speed" inputmode="numeric" min="3" max="120" value="${sp}"></label></div></div>
      <div><h4>Shortcuts</h4><dl class="keys">${ZB.phone ? `<dt>Swipe left or up</dt><dd>Next</dd><dt>Swipe right or down</dt><dd>Back. On the first one, looks for new ones</dd><dt>Double-tap</dt><dd>Save</dd><dt>Tap</dt><dd>Zoom in, or pause a video</dd><dt>Turn it sideways</dt><dd>Bigger, with the words next to it</dd></dl></div>` : `<dt>Swipe left or up, → ↓ Space</dt><dd>Next</dd><dt>Swipe right or down, ← ↑</dt><dd>Back</dd>${P().save ? '<dt>Double-tap, L</dt><dd>Save</dd>' : ''}<dt>Tap, Z</dt><dd>Zoom in, or pause a video</dd>${tabs().length > 1 ? `<dt>1 to ${Math.min(9, tabs().length)}</dt><dd>Swap profiles</dd>` : ''}<dt>G</dt><dd>See them all</dd><dt>P</dt><dd>TV mode</dd><dt>M</dt><dd>Sound on or off</dd>${P().filters ? '<dt>F</dt><dd>Live filter</dd>' : ''}${P().hide ? '<dt>H</dt><dd>Hide this one</dd>' : ''}</dl></div>`}`);
  }
  // Fills the screen with one picture. Tall ones fit the width and scroll. Tap to go bigger or smaller.
  function zoom() {
    if (ZB.strip(list[at]?.media[pic] || {})) return;
    const m = list[at]?.media[pic]; if (!m || hiddenNow(list[at])) return;
    if (m.kind === 'video') { ZB.close(sheet); const v = $('#stage video'); if (v) { v.currentTime = 0; start(v); } return; }
    ZB.open(reader, `<button type="button" class="ghost shut" data-a="shut" aria-label="Close">${I.x}</button><div class="page" id="page"><img src="${esc(m.src)}" alt="${esc(m.alt)}"></div>`);
    const page = $('#page'), im = $('img', page);
    const fit = () => { page.classList.toggle('tallpage', im.naturalHeight / im.naturalWidth > innerHeight / innerWidth * 1.1); }; im.complete ? fit() : im.onload = fit;
    im.onclick = e => { const big = page.classList.toggle('big'); if (big) { const r = im.getBoundingClientRect(); page.scrollTo(e.offsetX / r.width * im.scrollWidth - innerWidth / 2, (e.offsetY / r.height) * im.clientHeight - innerHeight / 2); } };
    clearTimeout(timer);
  }

  // ---- TV mode: moves on by itself ----
  function step() {
    if (!playing || !F || grid) return;
    if (pic < (list[at]?.media.length || 1) - 1) return show(pic + 1);
    if (at < list.length - 1) return go(1);
    before = new Set(seen); at = 0; pic = 0; load(); // around again, with anything new first
  }
  function schedule(secs = panning || speed()) {
    clearTimeout(timer); const t = $('#tick'), m = list[at]?.media[pic]; if (!playing || !m) return;
    if (m.kind === 'video') { if (t) t.parentElement.hidden = true; return; }
    if (t) { t.parentElement.hidden = false; t.style.transition = 'none'; t.style.width = '0'; void t.offsetWidth; t.style.transition = `width ${secs}s linear`; t.style.width = '100%'; }
    timer = setTimeout(() => sheet.open || reader.open ? schedule(3) : step(), secs * 1000);
  }
  function stopTV() { clearTimeout(timer); clearTimeout(watchdog); }
  // Asks the device to keep its screen on. Browsers only allow this on https and on this computer.
  async function keepAwake() { try { if (playing && !document.hidden && (!wake || wake.released)) wake = await navigator.wakeLock?.request('screen'); else if (!playing) { await wake?.release(); wake = null; } } catch {} }
  function setPlaying(on) { playing = on; stopTV(); keepAwake(); if (on) grid = false; awake(); draw(); }

  // ---- moving ----
  function jump(i) { grid = false; at = i; pic = 0; draw(); }
  function go(d, whole) {
    const x = list[at];
    if (!whole && x && pic + d >= 0 && pic + d < x.media.length) return show(pic + d);
    const to = at + d; if (to < 0) ZB.check?.(); if (to < 0 || to > list.length) { const s = $('#slide') || $('#deck .fin'); if (s) { s.classList.add('back'); s.style.transform = ''; } return; }
    const s = moving ? null : $('#slide') || $('#deck .fin');
    at = to; pic = 0;
    if (!s || still()) return draw();
    $('video', s)?.pause(); s.classList.remove('back'); s.classList.add('out'); s.style.transform = `translateX(${d > 0 ? -110 : 110}%)`; s.style.opacity = 0;
    moving = setTimeout(() => { draw(); const n = $('#slide') || $('#deck .fin'); if (!n) return; n.style.transform = `translateX(${d > 0 ? 30 : -30}%)`; n.style.opacity = 0; void n.offsetWidth; n.classList.add('in'); n.style.transform = ''; n.style.opacity = 1; }, 150);
  }
  async function heart(on) {
    const x = list[at]; if (!x || !P().save) return;
    on ??= !x.saved; const was = x.saved, b = $('[data-a=heart]'); x.saved = on; x.savedAt = on ? Date.now() : 0; b?.setAttribute('aria-pressed', on);
    if (on) { const h = $('.burst'); h?.classList.remove('pop'); void h?.offsetWidth; h?.classList.add('pop'); navigator.vibrate?.(12); }
    try { if (on !== was) await api(URL_ + '/heart', { id: x.id, on }); if (on && !told) { told = true; say('Saved. Find it under Saved.'); } }
    catch (er) { x.saved = was; b?.setAttribute('aria-pressed', was); say(er.message); }
  }
  async function hide(source) {
    const x = list[at]; if (!x || !P().hide) return;
    ZB.close(sheet);
    try {
      await api(URL_ + '/hide', { id: x.id, source }); F.tag = '';
      const name = F.sources.find(s => s.id === x.src)?.name;
      F.items = F.items.filter(i => i.id !== x.id && !(source && i.src === x.src && !i.saved)); pic = 0; build(list.slice(0, at).map(i => i.id)); draw();
      say(source ? `Hidden. Nothing more from ${name}.` : 'Hidden', async () => { await api(URL_ + '/hide', { id: x.id, source, undo: true }).catch(() => {}); await load(true); const i = list.findIndex(y => y.id === x.id); if (i >= 0) jump(i); });
    } catch (er) { say(er.message); }
  }
  function gestures(s) {
    let x0 = null, y0 = 0, dx = 0, dy = 0, t0 = 0, lastTap = 0, axis = '';
    s.onpointerdown = e => { if (e.button || e.target.closest('button,a,.scrub,.slide-cap.open')) return; x0 = e.clientX; y0 = e.clientY; dx = dy = 0; axis = ''; t0 = Date.now(); s.setPointerCapture(e.pointerId); s.classList.remove('back', 'in'); };
    s.onpointermove = e => {
      if (x0 === null) return; dx = e.clientX - x0; dy = e.clientY - y0;
      axis ||= Math.abs(dx) > 8 || Math.abs(dy) > 8 ? (Math.abs(dx) > Math.abs(dy) ? 'x' : 'y') : '';
      if (axis) s.style.transform = axis === 'x' ? `translateX(${dx}px) rotate(${dx / 40}deg)` : `translateY(${dy}px)`;
    };
    s.onpointerup = s.onpointercancel = e => {
      if (x0 === null) return; x0 = null;
      const d = axis === 'x' ? dx : axis === 'y' ? dy : 0, quick = Math.abs(d) / Math.max(1, Date.now() - t0) > 0.5 && Math.abs(d) > 25;
      if (e.type === 'pointerup' && (Math.abs(d) > 70 || quick)) {
        // Sideways goes through the pictures of a post first. Up and down always goes to the next post.
        const n = list[at].media.length, dir = d < 0 ? 1 : -1;
        if (axis === 'x' && n > 1 && pic + dir >= 0 && pic + dir < n) { s.classList.add('back'); s.style.transform = ''; return show(pic + dir); }
        return go(dir, true);
      }
      s.classList.add('back'); s.style.transform = '';
      if (axis || e.type !== 'pointerup') return;
      const t = Date.now(), cap = document.elementFromPoint(e.clientX, e.clientY)?.closest('.slide-cap');
      if (cap) { cap.classList.add('open'); return; }
      if (t - lastTap < 300 && P().save) { lastTap = 0; return heart(true); }
      lastTap = t; setTimeout(() => { if (lastTap !== t || !s.isConnected) return; const v = $('video', s); if (v) v.paused ? start(v) : v.pause(); else if (!playing) zoom(); }, P().save ? 310 : 0);
    };
  }

  // ---- buttons, keys and forms ----
  // Shares the picture itself when the device allows it, since feed links here only work at home.
  async function share() {
    const x = list[at], m = x.media[pic], text = x.text || '';
    try {
      const blob = await (await fetch(m.src)).blob(), file = new File([blob], m.src.split('/').pop(), { type: blob.type });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text });
      else if (x.link) await navigator.share({ url: x.link, text }); else say('This device can’t share pictures. Try Download it.');
    } catch (e) { if (e.name !== 'AbortError') say('Couldn’t share that one.'); }
  }
  const flip = (a, v) => a.includes(v) ? a.filter(x => x !== v) : [...a, v];
  function refilter() { store('filter', filter); at = pic = 0; shownMax = 60; build(); draw(); filterParts(); }
  const H = {
    again: () => load(), prev: () => go(-1), next: () => go(1), heart: () => heart(), top: () => jump(0), pic: b => show(+b.dataset.v), jump: b => jump(+b.dataset.v),
    refresh: async () => {
      if (ZB.check) return ZB.check();
      const had = new Set(F.items.map(x => x.id)); before = new Set(seen);
      if (await load(true) === false) return say('Can’t reach Zom’s Feed right now.');
      const n = itemsIn().filter(x => !had.has(x.id)).length; say(n ? `${n} new` : 'Nothing new yet');
    },
    // Going to Saved is a step you can go back from. Swapping profiles isn't, or Back would take forever.
    tab: (b, e) => {
      const v = b.dataset.v; e.preventDefault();
      if (sheet.open) { ZB.close(sheet); addEventListener('popstate', () => swap(v), { once: true }); }
      else if ((v === 'saved') !== (view === 'saved')) location.hash = v; else swap(v);
    },
    profiles: profilesSheet, editprof: b => editProfile(b.dataset.v), filterprof: () => editProfile(null, { src: filter.src.filter(id => F.follows.some(c => c.id === id)) }),
    profsrc: b => { const v = b.dataset.v, on = !draft.src.has(v); on ? draft.src.add(v) : draft.src.delete(v); b.setAttribute('aria-pressed', on); },
    profup: async b => { if (await setProfile({ id: b.dataset.v, to: +b.dataset.to })) profilesSheet(); },
    delprof: async b => {
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Delete it?'; return; }
      const name = F.profiles.find(p => p.id === draft.id)?.name;
      if (await setProfile({ id: draft.id, del: true })) { F.profiles.length ? profilesSheet() : ZB.close(sheet); say(`${name} is gone. You still follow what was in it.`); }
    },
    putin: async b => {
      const p = F.profiles.find(q => q.id === b.dataset.v), c = b.dataset.src; if (!p) return;
      const on = !p.src.includes(c), r = await setProfile({ id: p.id, src: on ? [...p.src, c] : p.src.filter(s => s !== c) }); if (!r) return;
      b.setAttribute('aria-pressed', on); if (profile()?.id === p.id && !on) ZB.close(sheet); say(on ? `Added to ${p.name}` : `Taken out of ${p.name}`);
    },
    more: moreSheet, filter: filterSheet, options: optionsSheet, zoom, close: () => ZB.close(sheet), shut: () => { ZB.close(reader); schedule(); },
    grid: () => { grid = !grid; shownMax = Math.max(60, at + 30); if (grid && playing) { playing = false; keepAwake(); } draw(); if (grid) $(`[data-a=jump][data-v="${at}"]`)?.scrollIntoView({ block: 'center' }); },
    showmore: () => { const m = $('#main'), y = m.scrollTop; shownMax += 90; draw(); m.scrollTop = y; },
    hide: () => hide(false), mutesrc: () => hide(true), share, reveal: () => { revealed.add(list[at].id); draw(); },
    clear: () => { filter = blank(); if ($('#fq')) $('#fq').value = ''; refilter(); },
    fsrc: b => { filter.src = flip(filter.src, b.dataset.id); refilter(); }, fkind: b => { filter.kind = b.dataset.v; refilter(); }, forder: b => { filter.order = b.dataset.v; refilter(); },
    theme: b => { ZB.setTheme(b.dataset.v); optionsSheet(); }, playpause: () => { ZB.close(sheet); setPlaying(!playing); },
    sound: () => { muted = !muted; store('sound', !muted); const v = $('#stage video'); if (v) { v.muted = muted; if (!muted) start(v); } frame(); },
    full: () => { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {}); },
    copylink: async () => { say(await ZB.copy(list[at].link) ? 'Copied' : 'Couldn’t copy it here. Use Open the original.'); },
    sendto: async b => { try { const r = await api(URL_ + '/send', { id: list[at].id, to: b.dataset.v, note: $('#note')?.value }); b.disabled = true; const to = r.name === 'You' ? 'them' : r.name; say(r.already ? (r.waiting ? `Already sent to ${to}` : `${r.name === 'You' ? 'They' : r.name} already ha${r.name === 'You' ? 've' : 's'} this one`) : r.waiting ? `Sent to ${to}. It needs an OK first.` : `Sent to ${to}`); } catch (e) { say(e.message); } },
  };
  document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) H[b.dataset.a]?.(b, e); });
  document.addEventListener('input', e => {
    if (e.target.id === 'fq') { filter.q = e.target.value; clearTimeout(typing); typing = setTimeout(refilter, 120); }
    if (e.target.id === 'speed') { const n = Math.min(120, Math.max(3, +e.target.value || 0)); store('speed', n || null); schedule(); }
  });
  document.addEventListener('change', e => {
    if (e.target.id === 'funseen') { filter.unseen = e.target.checked; refilter(); }
    if (e.target.id === 'showall') setProfile({ all: e.target.checked });
  });
  document.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey || !F || F.closed) return;
    if (reader.open && e.key.toLowerCase() === 'z') return H.shut();
    if (sheet.open || reader.open || e.target.closest?.('input,textarea')) return;
    const k = e.key.toLowerCase();
    if ((k === ' ' || k === 'enter') && e.target.closest?.('button,a')) return; // that presses the button itself
    if (/^[1-9]$/.test(k) && tabs()[k - 1]) return view === 'saved' ? void (location.hash = tabs()[k - 1][0]) : swap(tabs()[k - 1][0]);
    if (grid) { if (k === 'g' || k === 'escape') H.grid(); else if (k === 'f' && P().filters) filterSheet(); return; }
    if ([' ', 'j', 'arrowdown', 'pagedown'].includes(k)) { e.preventDefault(); go(1, true); } else if (['k', 'arrowup', 'pageup'].includes(k)) { e.preventDefault(); go(-1, true); }
    else if (k === 'arrowright') { e.preventDefault(); go(1); } else if (k === 'arrowleft') { e.preventDefault(); go(-1); }
    else if (k === 'l' || k === 'enter') heart(); else if (k === 'p') setPlaying(!playing); else if (k === 'm') H.sound(); else if (k === 'g') H.grid(); else if (k === 'z') zoom();
    else if (k === 'f' && P().filters) filterSheet(); else if (k === 'h') hide(false); else if (k === '?') optionsSheet();
  });
  let wheelAt = 0;
  document.addEventListener('wheel', e => {
    if (!F || F.closed || grid || sheet.open || reader.open || e.ctrlKey || e.target.closest('.slide-cap.open,.fin') || Math.abs(e.deltaY) < 20 || Date.now() - wheelAt < 450) return;
    wheelAt = Date.now(); go(e.deltaY > 0 ? 1 : -1, true);
  }, { passive: true });
  document.addEventListener('submit', async e => {
    e.preventDefault();
    if (e.target.id === 'prof') {
      const d = new FormData(e.target), was = draft.id, go = e.target.querySelector('.go'); go.disabled = true;
      const r = await setProfile({ id: draft.id, name: d.get('name'), src: [...draft.src], sent: d.has('sent'), order: d.get('order') }); go.disabled = false; if (!r) return;
      if (!was) filter = blank(), store('filter', filter);
      addEventListener('popstate', () => { swap('p-' + r.id); if (!was) say(`${r.name} is ready. Swap back any time with the tabs.`); }, { once: true });
      return ZB.close(sheet);
    }
    const what = new FormData(e.target).get('what').trim(); if (!what) return;
    try { await api(URL_ + '/ask', { what }); e.target.reset(); document.activeElement?.blur(); say('Asked. You’ll see it here if it’s added.'); } catch (er) { say(er.message); }
  });
  addEventListener('hashchange', () => swap(location.hash.slice(1) || 'new'));
  // In full screen the buttons get out of the way until you move.
  // TV mode does the same without full screen, since many TV browsers don't have it.
  let idle; function awake() {
    const c = document.body.classList; c.remove('idle'); c.toggle('tv', playing); clearTimeout(idle);
    idle = setTimeout(() => { if (sheet.open || reader.open || document.activeElement?.matches('input')) return awake(); if (document.fullscreenElement || (playing && F && !F.closed)) c.add('idle'); }, 3000);
  }
  for (const e of ['pointermove', 'pointerdown', 'keydown']) document.addEventListener(e, awake);
  document.addEventListener('fullscreenchange', () => { document.body.classList.toggle('immersive', !!document.fullscreenElement); awake(); });
  document.addEventListener('visibilitychange', () => {
    const v = $('#stage video');
    if (document.hidden) { leftAt = Date.now(); report(); stopTV(); v?.pause(); return; }
    if (!F) return; keepAwake();
    if (Date.now() - leftAt > 30 * 60e3 && !sheet.open && !reader.open) { places.clear(); before = new Set(seen); at = pic = 0; return load(); } // back after a while: start with what's new
    if (v && !hiddenNow(list[at])) start(v); schedule(); load(true);
  });
  addEventListener('pagehide', report);
  setInterval(() => { if (F && !document.hidden) load(true); }, 5 * 60e3);
  // New ones came in while the feed is open (the phone app says so right away).
  ZB.news = async () => { if (!F) return load(); F.tag = ''; await load(true); if (F && !F.closed && !list[at] && !grid) draw(); };
  pickView(); load();
})();
