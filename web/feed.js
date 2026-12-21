// One person's feed, one meme at a time, full screen.
// Swipe left or up for the next one, right or down for the one before. Double-tap to save.
// Videos and GIFs play on their own. With a live filter, a menu to hide things, TV mode and shortcuts.
(() => {
  const { $, esc, api, say } = ZB;
  const token = location.pathname.split('/').pop();
  document.head.insertAdjacentHTML('beforeend', `<link rel="manifest" href="/f/${encodeURIComponent(token)}/manifest.webmanifest">`);
  const store = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(`zf-${k}-${token}`)); localStorage.setItem(`zf-${k}-${token}`, JSON.stringify(v)); } catch {} };
  const seen = new Set(store('seen') || []);
  const keepSeen = () => store('seen', [...seen].slice(-3000));
  const blank = () => ({ q: '', src: [], kind: 'all', order: '', unseen: false });
  let F = null, list = [], at = 0, view = 'new', filter = { ...blank(), ...(store('filter') || {}) }, sheet = '', muted = true, playing = false, timer = null, wake = null, revealed = new Set();
  const seed = Math.random();
  const P = () => F.prefs;
  const ic = d => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const I = {
    prev: ic('<path d="M15 18l-6-6 6-6"/>'), next: ic('<path d="M9 18l6-6-6-6"/>'),
    filter: ic('<path d="M3 5h18M6 12h12M10 19h4"/>'), more: ic('<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'),
    full: ic('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'), play: ic('<path d="M7 4l13 8-13 8z"/>'), pause: ic('<path d="M7 4v16M17 4v16"/>'),
    sound: ic('<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>'), mute: ic('<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M22 9l-6 6M16 9l6 6"/>'),
    help: ic('<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h0"/>'),
  };

  async function load(keepPlace) {
    try {
      const cur = list[at]?.id;
      F = await api('/api/feed/' + token);
      muted = !P().sound;
      if (!P().filters) filter = blank();
      if (P().autoplay && !keepPlace) playing = true;
      build();
      if (keepPlace && cur) { const i = list.findIndex(x => x.id === cur); if (i >= 0) at = i; }
      draw();
    } catch (e) {
      $('#main').innerHTML = `<div class="empty">${ZB.nothing}<h2>${e.status === 410 ? 'This feed link doesn’t work anymore' : 'Can’t open your feed'}</h2><p>${esc(e.message)}</p>${e.status === 410 ? '' : '<button type="button" class="go" data-a="again">Try again</button>'}</div>`;
    }
  }

  // ---- the live filter and the order ----
  const filtering = () => filter.q || filter.src.length || filter.kind !== 'all' || filter.unseen || filter.order;
  function matches(x) {
    if (filter.src.length && !filter.src.includes(x.src)) return false;
    if (filter.kind === 'image' && x.kind !== 'image') return false;
    if (filter.kind === 'moving' && x.kind === 'image') return false;
    if (filter.unseen && seen.has(x.id)) return false;
    if (filter.q) { const q = filter.q.toLowerCase(); if (!(x.text + ' ' + x.who + ' ' + x.author + ' ' + x.media.map(m => m.alt).join(' ')).toLowerCase().includes(q)) return false; }
    return true;
  }
  const rand = id => { let h = seed * 1e9; for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 2147483647; return h; };
  function build() {
    let items = (view === 'saved' ? F.items.filter(x => x.saved) : F.items).filter(matches);
    const order = filter.order || P().order;
    if (order === 'newest' || view === 'saved') items = [...items].sort((a, b) => b.at - a.at);
    else if (order === 'top') items = [...items].sort((a, b) => b.score - a.score);
    else if (order === 'shuffle') items = [...items].sort((a, b) => rand(a.id) - rand(b.id));
    else { const fresh = items.filter(x => !seen.has(x.id)).sort((a, b) => a.at - b.at), old = items.filter(x => seen.has(x.id)).sort((a, b) => b.at - a.at); items = [...fresh, ...old]; }
    list = items; at = Math.min(at, list.length);
  }
  const unseen = () => F.items.filter(x => !seen.has(x.id)).length;

  // ---- drawing ----
  function draw() {
    document.title = `${F.name === 'You' ? 'Your' : F.name + '’s'} feed · Zom’s Feed`;
    $('#banner').innerHTML = F.demo ? '<div class="banner"><div><p><b>Live demo.</b> Try anything. It’s made-up data and goes away when the demo stops.</p></div></div>' : '';
    const x = list[at];
    if (x && !seen.has(x.id)) { seen.add(x.id); keepSeen(); }
    if (F.closed) {
      $('.tabs').innerHTML = ''; $('#tools').innerHTML = '';
      $('#main').innerHTML = `<div class="empty">${ZB.nothing}<h2>Resting until ${esc(F.closed)}</h2><p>Your feed is closed for now. See you later.</p></div>`;
      return;
    }
    $('.tabs').innerHTML = [['new', 'Feed'], ...(P().save ? [['saved', 'Saved']] : [])].map(([v, l]) => `<a href="#${v}" ${view === v ? 'aria-current="page"' : ''}>${l}${v === 'new' && unseen() ? ` <span class="pill num">${unseen()}</span>` : ''}</a>`).join('');
    $('#tools').innerHTML = `${P().filters ? `<button type="button" class="ghost tool ${filtering() ? 'on' : ''}" data-a="filter" aria-label="Live filter" aria-expanded="${sheet === 'filter'}">${I.filter}<span class="tool-l">Filter${filtering() ? ' on' : ''}</span></button>` : ''}
      ${document.fullscreenEnabled ? `<button type="button" class="ghost tool" data-a="full" aria-label="Full screen">${I.full}</button>` : ''}
      <button type="button" class="ghost tool" data-a="help" aria-label="Shortcuts">${I.help}</button>`;
    const end = !x;
    $('#main').innerHTML = `<div class="play ${P().captions ? '' : 'nocap'}">
      <div class="play-top"><span class="num">${end ? (list.length ? `${list.length} of ${list.length}` : '') : `${at + 1} of ${list.length}`}${filtering() ? ` · <button type="button" class="linkish" data-a="clear">filtered from ${F.items.length}, clear</button>` : ''}</span><span>${x ? esc(x.day === F.today ? 'Today' : ZB.dayName(x.day)) : ''}</span></div>
      <div class="play-bar" aria-hidden="true"><span id="fill"></span></div>
      ${playing && x ? `<div class="tick" aria-hidden="true"><span id="tick"></span></div>` : ''}
      <div class="deck" id="deck">${end ? finish() : slide(x)}</div>
      <div class="play-ctl">
        <button type="button" class="ghost" data-a="prev" ${at === 0 ? 'disabled' : ''} aria-label="Previous">${I.prev}</button>
        ${P().autoplay || playing ? `<button type="button" class="ghost" data-a="playpause" aria-label="${playing ? 'Pause' : 'Play'}">${playing ? I.pause : I.play}</button>` : ''}
        ${x && x.kind === 'video' ? `<button type="button" class="ghost" data-a="sound" aria-label="${muted ? 'Sound on' : 'Sound off'}">${muted ? I.mute : I.sound}</button>` : ''}
        ${x && P().save ? `<button type="button" class="heart big" data-a="heart" aria-pressed="${x.saved}" aria-label="${x.saved ? 'Saved' : 'Save'}">${ZB.heart}</button>` : ''}
        ${x && (P().hide || x.link || P().links) ? `<button type="button" class="ghost" data-a="more" aria-label="More" aria-expanded="${sheet === 'more'}">${I.more}</button>` : ''}
        <button type="button" class="ghost" data-a="next" ${end ? 'disabled' : ''} aria-label="Next">${I.next}</button>
      </div></div>${sheet ? sheetHtml(x) : ''}`;
    $('#fill').style.width = list.length ? `${Math.min(100, ((at + (end ? 0 : 1)) / list.length) * 100)}%` : '0';
    preload(); gestures($('#deck')); media(); schedule();
    if (sheet === 'filter') { const q = $('#fq'); if (q && document.activeElement !== q && filter._focus) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }
  }
  const slide = x => {
    const hidden = x.nsfw && !revealed.has(x.id);
    const items = x.media.map(m => m.kind === 'video'
      ? `<video src="${esc(m.src)}" ${muted ? 'muted' : ''} loop playsinline preload="metadata" aria-label="${esc(m.alt || 'Video')}"></video>`
      : `<img src="${esc(m.src)}" alt="${esc(m.alt)}" ${m.w ? `width="${+m.w}" height="${+m.h}"` : ''} draggable="false">`).join('');
    return `<article class="slide" id="slide"><div class="pics ${hidden ? 'blur' : ''}">${items}</div>
      ${x.media.length > 1 ? `<span class="many num">${x.media.length} pictures, swipe inside</span>` : ''}
      ${hidden ? '<button type="button" class="veil" data-a="reveal"><b>Sensitive</b><span>Tap to show</span></button>' : ''}
      <div class="burst" aria-hidden="true">${ZB.heart}</div>
      ${P().captions && (x.text || x.who) ? `<div class="slide-cap">${x.text ? `<p>${esc(x.text)}</p>` : ''}${x.who ? `<p class="hint">${esc(x.who)}${x.author && x.author !== x.who ? ' · ' + esc(x.author) : ''}${x.saved ? '. Saved' : ''}</p>` : ''}</div>` : ''}</article>`;
  };
  function finish() {
    const open = F.mode === 'open' && F.left === null, saved = view === 'saved';
    const title = saved ? (list.length ? 'That’s all your saved ones' : 'Nothing saved yet') : filtering() && !list.length ? 'Nothing matches the filter' : !list.length ? 'Nothing here yet' : open ? 'You’re all caught up' : 'That’s everything for today';
    const sub = saved ? (list.length ? '' : 'Double-tap a picture to keep it here.') : filtering() ? 'Change the filter to see more.' : !list.length ? 'Check back later.' : open ? 'No ads, no algorithm, no bottomless scroll.' : 'More tomorrow.';
    return `<div class="fin">${ZB.nothing}<h2>${title}</h2><p>${sub}</p>
      <div class="row">${filtering() ? '<button type="button" class="go" data-a="clear">Clear the filter</button>' : ''}${list.length ? '<button type="button" data-a="top">Back to the first one</button>' : ''}</div>
      ${saved || !P().ask ? '' : asked ? '<p><b>Asked.</b></p>' : '<form id="ask"><input name="what" maxlength="100" placeholder="Want someone added?" aria-label="Ask for a creator" required><button class="go">Ask</button></form>'}</div>`;
  }
  let asked = false;
  function sheetHtml(x) {
    if (sheet === 'more' && x) {
      const src = F.sources.find(s => s.id === x.src);
      return `<div class="scrim" data-a="close"></div><div class="sheet" role="dialog" aria-label="More"><h3>This meme</h3>
        ${P().hide ? `<button type="button" data-a="hide">Hide this one</button>${src && x.src ? `<button type="button" data-a="mutesrc">Hide everything from ${esc(src.name)}</button>` : ''}` : ''}
        ${x.link ? `<a class="btn" href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">Open the original</a>` : ''}
        ${P().links && navigator.share ? '<button type="button" data-a="share">Share…</button>' : ''}
        ${P().links ? `<a class="btn" href="${esc(x.media[0]?.src)}" download>Download it</a>` : ''}
        <button type="button" class="ghost" data-a="close">Close</button></div>`;
    }
    if (sheet === 'filter') {
      const counts = Object.fromEntries(F.sources.map(s => [s.id, F.items.filter(i => i.src === s.id).length]));
      return `<div class="scrim" data-a="close"></div><div class="sheet" role="dialog" aria-label="Live filter"><div class="row"><h3 class="grow">Live filter</h3><span class="hint num" id="fcount">${list.length} match</span></div>
        <input id="fq" type="search" placeholder="Search words in posts" value="${esc(filter.q)}" aria-label="Search" autocomplete="off">
        ${F.sources.length > 1 ? `<div><h4>From</h4><div class="chips">${F.sources.map(s => `<button type="button" class="chip" data-a="fsrc" data-id="${esc(s.id)}" aria-pressed="${filter.src.includes(s.id)}">${esc(s.name)} <span class="num dim">${counts[s.id]}</span></button>`).join('')}</div></div>` : ''}
        <div><h4>Kind</h4><div class="seg" role="group" aria-label="Kind">${[['all', 'Everything'], ['image', 'Pictures'], ['moving', 'GIFs and videos']].map(([v, l]) => `<button type="button" data-a="fkind" data-v="${v}" aria-pressed="${filter.kind === v}">${l}</button>`).join('')}</div></div>
        <div><h4>Order</h4><div class="seg" role="group" aria-label="Order">${[['', 'Usual'], ['newest', 'Newest'], ['top', 'Most liked'], ['shuffle', 'Shuffle']].map(([v, l]) => `<button type="button" data-a="forder" data-v="${v}" aria-pressed="${filter.order === v}">${l}</button>`).join('')}</div></div>
        <label class="opt"><input type="checkbox" id="funseen" ${filter.unseen ? 'checked' : ''}><span>Only ones I haven’t seen</span></label>
        <div class="row"><button type="button" class="go" data-a="close">Show ${list.length}</button><button type="button" class="ghost" data-a="clear">Clear</button></div></div>`;
    }
    if (sheet === 'help') return `<div class="scrim" data-a="close"></div><div class="sheet" role="dialog" aria-label="Shortcuts"><h3>Shortcuts</h3>
      <dl class="keys"><dt>Swipe left or up, → ↓ Space</dt><dd>Next</dd><dt>Swipe right or down, ← ↑</dt><dd>Back</dd>${P().save ? '<dt>Double-tap, L</dt><dd>Save</dd>' : ''}<dt>P</dt><dd>Play or pause</dd><dt>M</dt><dd>Sound on or off</dd>${P().filters ? '<dt>F</dt><dd>Live filter</dd>' : ''}${P().hide ? '<dt>H</dt><dd>Hide this one</dd>' : ''}<dt>Esc</dt><dd>Close</dd></dl>
      <button type="button" class="go" data-a="close">Got it</button></div>`;
    return '';
  }
  function preload() { for (const x of list.slice(at + 1, at + 3)) for (const m of x.media) if (m.kind !== 'video') { const im = new Image(); im.src = m.src; } }
  function media() {
    const v = document.querySelector('#slide video'); if (!v) return;
    v.muted = muted;
    if (!(list[at]?.nsfw && !revealed.has(list[at].id))) v.play().catch(() => { muted = true; v.muted = true; v.play().catch(() => {}); });
  }

  // ---- TV mode: moves on by itself ----
  function schedule() {
    clearTimeout(timer);
    const t = $('#tick'); if (!playing || !list[at] || sheet) return;
    const secs = Math.max(3, P().autoplay || 8);
    const v = document.querySelector('#slide video');
    const go_ = () => { if (at >= list.length - 1) { at = 0; build(); draw(); } else go(1); };
    if (v) { v.loop = false; v.onended = go_; if (t) t.parentElement.hidden = true; return; }
    if (t) { t.style.transition = 'none'; t.style.width = '0'; requestAnimationFrame(() => requestAnimationFrame(() => { t.style.transition = `width ${secs}s linear`; t.style.width = '100%'; })); }
    timer = setTimeout(go_, secs * 1000);
  }
  async function setPlaying(on) {
    playing = on; draw();
    try { if (on && 'wakeLock' in navigator) wake = await navigator.wakeLock.request('screen'); else { wake?.release(); wake = null; } } catch {}
  }

  // ---- moving ----
  const still = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
  function go(d) {
    const to = at + d; if (to < 0 || to > list.length) return;
    const s = $('#slide') || $('#deck .fin');
    if (!s || still()) { at = to; return draw(); }
    s.classList.add('out'); s.style.transform = `translateX(${d > 0 ? -110 : 110}%)`; s.style.opacity = 0;
    setTimeout(() => { at = to; draw(); const n = $('#slide') || $('#deck .fin'); if (!n) return; n.classList.add('in'); n.style.transform = `translateX(${d > 0 ? 40 : -40}%)`; n.style.opacity = 0; requestAnimationFrame(() => requestAnimationFrame(() => { n.style.transform = ''; n.style.opacity = 1; })); }, 170);
  }
  async function heart(on) {
    const x = list[at]; if (!x || !P().save) return;
    on ??= !x.saved; x.saved = on;
    const b = $('[data-a=heart]'); b?.setAttribute('aria-pressed', on); b?.setAttribute('aria-label', on ? 'Saved' : 'Save');
    if (on) { const h = $('.burst'); h?.classList.remove('pop'); void h?.offsetWidth; h?.classList.add('pop'); navigator.vibrate?.(12); }
    try { await api(`/api/feed/${token}/heart`, { id: x.id, on }); if (on) say('Saved. Find it under Saved.'); }
    catch (er) { x.saved = !on; b?.setAttribute('aria-pressed', !on); say(er.message); }
  }
  async function hide(source) {
    const x = list[at]; if (!x) return;
    sheet = '';
    const gone = source ? F.items.filter(i => i.src === x.src).map(i => i.id) : [x.id];
    try {
      await api(`/api/feed/${token}/hide`, { id: x.id, source });
      F.items = F.items.filter(i => !gone.includes(i.id)); build(); draw();
      const name = F.sources.find(s => s.id === x.src)?.name;
      say(source ? `Hidden. Nothing more from ${name}.` : 'Hidden', async () => { await api(`/api/feed/${token}/hide`, { id: x.id, source, undo: true }).catch(() => {}); load(true); });
    } catch (er) { say(er.message); draw(); }
  }
  function gestures(deck) {
    const s = deck.querySelector('.slide'); if (!s) return;
    const many = s.querySelectorAll('.pics > *').length > 1;
    let x0 = null, y0 = 0, dx = 0, dy = 0, lastTap = 0, axis = '';
    s.onpointerdown = e => { if ((many && e.target.closest('.pics')) || e.target.closest('button,a')) return; x0 = e.clientX; y0 = e.clientY; dx = dy = 0; axis = ''; s.setPointerCapture(e.pointerId); s.classList.remove('back'); };
    s.onpointermove = e => {
      if (x0 === null) return; dx = e.clientX - x0; dy = e.clientY - y0;
      axis ||= Math.abs(dx) > 8 || Math.abs(dy) > 8 ? (Math.abs(dx) > Math.abs(dy) ? 'x' : 'y') : '';
      if (axis === 'x') s.style.transform = `translateX(${dx}px) rotate(${dx / 40}deg)`;
      if (axis === 'y') s.style.transform = `translateY(${dy}px)`;
    };
    s.onpointerup = s.onpointercancel = e => {
      if (x0 === null) return; x0 = null;
      const d = axis === 'x' ? dx : axis === 'y' ? dy : 0;
      if (e.type === 'pointerup' && Math.abs(d) > 70) return go(d < 0 ? 1 : -1);
      s.classList.add('back'); s.style.transform = '';
      if (!axis && e.type === 'pointerup') {
        const t = Date.now();
        if (t - lastTap < 320) { heart(true); lastTap = 0; }
        else { lastTap = t; const v = s.querySelector('video'); if (v) setTimeout(() => { if (lastTap === t) v.paused ? v.play() : v.pause(); }, 330); }
      }
    };
  }

  // ---- buttons, keys and forms ----
  // Shares the picture itself when the phone allows it, since feed links here only work at home.
  async function share(x) {
    const m = x.media[0], text = x.text || '';
    try {
      const blob = await (await fetch(m.src)).blob(), file = new File([blob], m.src.split('/').pop(), { type: blob.type });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text, ...(x.link ? { url: x.link } : {}) });
      else if (x.link) await navigator.share({ url: x.link, text });
      else say('This device can’t share pictures. Try Download it.');
    } catch (e) { if (e.name !== 'AbortError') say('Couldn’t share that one.'); }
  }
  const flip = (a, v) => a.includes(v) ? a.filter(x => x !== v) : [...a, v];
  function refilter(keepFocus) { store('filter', { ...filter, _focus: undefined }); at = 0; build(); filter._focus = keepFocus; draw(); filter._focus = false; }
  const H = {
    again: () => load(), prev: () => go(-1), next: () => go(1), heart: () => heart(), top: () => { at = 0; draw(); },
    more: () => { sheet = sheet === 'more' ? '' : 'more'; draw(); }, filter: () => { sheet = sheet === 'filter' ? '' : 'filter'; draw(); }, help: () => { sheet = 'help'; draw(); },
    close: () => { sheet = ''; draw(); }, hide: () => hide(false), mutesrc: () => hide(true), share: () => share(list[at]),
    reveal: () => { revealed.add(list[at].id); draw(); },
    clear: () => { filter = blank(); sheet = ''; refilter(); },
    fsrc: b => { filter.src = flip(filter.src, b.dataset.id); refilter(); }, fkind: b => { filter.kind = b.dataset.v; refilter(); }, forder: b => { filter.order = b.dataset.v; refilter(); },
    playpause: () => setPlaying(!playing),
    sound: () => {
      muted = !muted;
      const v = document.querySelector('#slide video'), b = $('[data-a=sound]');
      if (v) { v.muted = muted; if (!muted) v.play().catch(() => {}); }
      if (b) { b.innerHTML = muted ? I.mute : I.sound; b.setAttribute('aria-label', muted ? 'Sound on' : 'Sound off'); }
    },
    full: () => { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {}); },
  };
  document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) H[b.dataset.a]?.(b); });
  document.addEventListener('input', e => { if (e.target.id === 'fq') { filter.q = e.target.value; store('filter', filter); at = 0; build(); const c = $('#fcount'); if (c) c.textContent = `${list.length} match`; } });
  document.addEventListener('change', e => { if (e.target.id === 'funseen') { filter.unseen = e.target.checked; refilter(); } });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && sheet) { sheet = ''; return draw(); }
    if (e.target.closest?.('input') || e.metaKey || e.ctrlKey || e.altKey || !F || F.closed) return;
    const k = e.key.toLowerCase();
    if (['arrowright', 'arrowdown', ' ', 'j'].includes(k)) { e.preventDefault(); go(1); }
    else if (['arrowleft', 'arrowup', 'k'].includes(k)) { e.preventDefault(); go(-1); }
    else if (k === 'l' || k === 'enter') heart();
    else if (k === 'p') setPlaying(!playing);
    else if (k === 'm') H.sound();
    else if (k === 'f' && P().filters) H.filter();
    else if (k === 'h' && P().hide) hide(false);
    else if (k === '?') H.help();
  });
  document.addEventListener('submit', async e => {
    e.preventDefault(); const what = new FormData(e.target).get('what').trim(); if (!what) return;
    try { await api(`/api/feed/${token}/ask`, { what }); asked = true; draw(); say('Asked'); } catch (er) { say(er.message); }
  });
  addEventListener('hashchange', () => { view = location.hash === '#saved' ? 'saved' : 'new'; at = 0; build(); draw(); });
  document.addEventListener('fullscreenchange', () => document.body.classList.toggle('immersive', !!document.fullscreenElement));
  document.addEventListener('visibilitychange', () => { if (document.hidden) { clearTimeout(timer); document.querySelector('#slide video')?.pause(); } else if (F) load(true); });
  setInterval(() => { if (F && !document.hidden && !sheet && !playing) load(true); }, 10 * 60e3);
  view = location.hash === '#saved' ? 'saved' : 'new';
  load();
})();
