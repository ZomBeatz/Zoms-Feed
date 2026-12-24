// The manager: review new posts, find sources, set up people, house rules and links.
(() => {
  const { $, esc, plural, api, say, ic } = ZB;
  const I = {
    warn: ic('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h0"/>'),
    x: ic('<path d="M18 6 6 18M6 6l12 12"/>'), check: ic('<path d="M20 6 9 17l-5-5"/>'), look: ic('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.5-4.5"/>'),
    ext: ic('<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>'),
    plus: ic('<path d="M12 5v14M5 12h14"/>'),
    refresh: ic('<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>'),
  };
  const NAMES = { review: 'Review', feeds: 'Feeds', sources: 'Sources', people: 'People', settings: 'Settings' }, ROUTES = Object.keys(NAMES);
  const mem = (k, v) => { try { if (v === undefined) return localStorage.getItem('zf-m-' + k); localStorage.setItem('zf-m-' + k, v); } catch {} };
  let S = null, tab = 'review', picked = null, sure = null, busy = false, lost = false, open = null, qrFor = null, dragging = false, later = false, watching = false;
  let wall = mem('review') === 'wall', sel = new Set(), topic = '', found = null, srcq = '', sort = mem('sort') || 'name', sendSel = null, look = null, prof = null;
  const setup = { topics: new Set(['memes', 'cats', 'comics']), preset: 'me', profiles: true };
  const rf = { src: '', q: '' };   // review filter
  const sheet = $('#sheet');

  async function load() {
    let same = false;
    try {
      const next = await api('/api/state?' + new URLSearchParams(rf));
      const key = JSON.stringify({ ...next, lastPull: 0, nextPull: 0, progress: 0, lastResult: 0, pulling: 0 });
      same = key === load.key && !lost; load.key = key; S = next; lost = false;
      if (rf.src && !S.waits[rf.src]) { rf.src = ''; return load(); }
    } catch (e) { if (e.status === 401 || e.status === 403) return location.reload(); lost = e.message; }
    if (watching && S && !S.pulling) { watching = false; report(); }
    if (same) drawTop(); else draw();
    clearTimeout(load.t); load.t = setTimeout(load, S?.pulling ? 1500 : lost ? 5000 : 30000);
  }
  async function act(name, data = {}, msg, undo) {
    try { const r = await api('/api/act/' + name, data); load.key = null; await load(); if (msg) say(typeof msg === 'function' ? msg(r) : msg, undo && (() => undo(r))); return r; }
    catch (e) { load.key = null; await load(); say(e.message); throw e; }
  }
  const quiet = p => p.catch(() => {});
  const nameOf = id => S.people.find(p => p.id === id)?.name || 'Someone', and = l => l.length > 2 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l.join(' and ');
  const route = () => { const h = location.hash.slice(1); tab = ROUTES.includes(h) ? h : 'review'; };
  const you = n => n === 'You' ? 'you' : n, names = ids => and(ids.map(id => you(nameOf(id))));
  const its = n => n === 'You' ? 'your' : esc(n) + '’s';

  function drawTop() {
    document.body.dataset.tab = tab;
    const fresh = S && !S.people.length;
    $('#tabs').innerHTML = fresh ? '' : ROUTES.map(k => {
      const n = !S ? 0 : k === 'review' ? S.waiting : k === 'sources' ? S.asks.length : 0;
      return `<a href="#${k}" ${tab === k ? 'aria-current="page"' : ''}>${NAMES[k]}${n ? ` <span class="pill num">${n}</span>` : ''}</a>`;
    }).join('');
    const b = $('#check'), pr = S?.progress; b.hidden = !!fresh || !S; b.disabled = !S || S.pulling || !S.creators.length; b.lastChild.textContent = pr?.total ? `Checking ${Math.min(pr.done + 1, pr.total)} of ${pr.total}…` : S?.pulling ? 'Checking…' : 'Check now';
    $('#when').textContent = !S || fresh ? '' : pr ? (pr.added ? `${plural(pr.added, 'new post')} so far` : pr.now.length ? `Reading ${pr.now.slice(0, 2).join(', ')}` : '') : 'Checked ' + ZB.ago(S.lastPull);
    $('#banner').innerHTML = lost ? `<div class="banner"><div><p>${I.warn} ${esc(lost)}</p></div></div>`
      : S?.demo ? '<div class="banner"><div><p><b>Live demo.</b> Try anything. It’s made-up data, nothing goes online, and it’s thrown away when the demo stops.</p></div></div>' : '';
  }
  function draw() {
    drawTop();
    if (!S) { $('#main').innerHTML = `<div class="empty"><p>${lost ? 'Waiting for Zom’s Feed…' : 'Opening Zom’s Feed…'}</p></div>`; return; }
    if (dragging) { later = true; return; } // never pull a card out from under a finger
    const m = $('#main'); if (document.activeElement?.matches('input:not([type=checkbox]):not([type=radio]),textarea,select') && m.contains(document.activeElement)) return;
    const y = m.scrollTop, old = $('.stack', m), dirty = [...m.querySelectorAll('form[data-dirty]')].map(f => [f.dataset.f, new FormData(f)]), opened = new Set([...m.querySelectorAll('details[open]')].map(d => d.id));
    m.innerHTML = S.people.length ? V[tab]() : V.welcome();
    // Keep the card that's showing, so its video doesn't start over every time something changes.
    const now = $('.stack', m); if (old && now && old.dataset.key === now.dataset.key) { now.replaceWith(old); $('.memo:not(.under) video', old)?.play().catch(() => {}); }
    for (const d of m.querySelectorAll('details')) if (opened.has(d.id)) d.open = true;
    for (const [f, data] of dirty) { const form = $(`[data-f=${f}]`, m); if (form) refill(form, data); }
    m.scrollTop = y; const card = $('.memo:not(.under)', m); if (card) drag(card);
  }
  // Puts back what someone typed but hasn't saved yet.
  function refill(f, data) { for (const el of f.elements) if (el.name) el.type === 'checkbox' ? el.checked = data.has(el.name) : el.type === 'radio' ? el.checked = data.get(el.name) === el.value : el.value = data.get(el.name) ?? ''; f.dataset.dirty = '1'; }

  // ---- small pieces ----
  const chips = (all, on, a, extra = '') => all.map(p => `<button type="button" class="chip" data-a="${a}" data-id="${esc(p.id)}" ${extra} aria-pressed="${on.includes(p.id)}">${esc(p.name)}</button>`).join('');
  const seg = (label, a, id, cur, opts) => `<div class="seg" role="group" aria-label="${esc(label)}">${opts.map(([v, l]) => `<button type="button" data-a="${a}" data-id="${esc(id)}" data-v="${v}" aria-pressed="${cur === v}">${l}</button>`).join('')}</div>`;
  const pick = (name, id, cur, opts, attr) => `<select ${attr}="${name}" data-id="${esc(id)}">${opts.map(([v, l]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const pics = (media, who) => `<div class="pics">${media.map(i => i.kind === 'video' ? `<video src="${esc(i.src)}" muted loop playsinline autoplay preload="metadata" aria-label="${esc(i.alt)}"></video>` : ZB.strip(i) ? `<p class="wordy">${esc(i.alt)}</p>` : `<img src="${esc(i.src)}" alt="${esc(i.alt)}" draggable="false">`).join('')}</div>`;
  const presets = (a, id, cur) => `<div class="presets">${Object.entries(S.presets).map(([k, p]) => `<button type="button" class="preset" data-a="${a}" data-id="${esc(id)}" data-v="${k}" ${cur !== undefined ? `aria-pressed="${cur === k}"` : ''}><b>${esc(p.label)}</b><span class="hint">${esc(p.note)}</span></button>`).join('')}</div>`;
  const qrBox = (link, note) => {
    let code = ''; try { code = ZBQR.svg(link, { label: 'Code for ' + link }); } catch {}
    return `<div class="qr">${code}<div><p>${note}</p>${/\/\/(localhost|127\.)/.test(link) ? '<p class="err">This link only works on this computer. Start Zom’s Feed with <code>--lan</code> so phones on your Wi-Fi can open it.</p>' : '<p class="hint">The phone has to be on the same Wi-Fi as this computer.</p>'}</div></div>`;
  };
  const linkRow = (link, label) => `<span class="linkrow"><input readonly value="${esc(link)}" aria-label="${esc(label)}"><button type="button" data-a="copy" data-v="${esc(link)}">Copy</button></span>`;
  const following = input => { const s = input.toLowerCase(), short = s.replace(/@[\w.-]+$/, ''); return S.creators.some(c => { const h = (c.handle || '').toLowerCase(); return h === s || h === '@' + s || (s[0] === '#' && h.startsWith(short + '@')) || c.ref?.toLowerCase() === s; }); };
  const offerRow = x => { const have = following(x.input); return `<div class="sugi"><div class="grow"><b>${esc(x.name)}</b> <span class="hint">${esc(x.where)}</span>${x.kid ? ' <span class="status ok">Good for kids</span>' : ''}${x.adult ? ' <span class="status warn">Adult</span>' : ''}<p class="hint">${esc(x.note)}</p></div>${have ? '<span class="status mute">Following</span>' : `<button type="button" class="ghost" data-a="preview" data-v="${esc(x.input)}">Look</button><button type="button" data-a="quickadd" data-v="${esc(x.input)}">Add</button>`}</div>`; };

  // ---- pages ----
  const V = {
    welcome() {
      const kid = setup.preset === 'kid', topics = Object.entries(S.topics).filter(([k]) => S.suggested.some(x => x.topic === k && (!kid || x.kid)));
      const n = picks().length;
      return `<div class="pad"><div class="hero"><img src="/icon.svg" alt="" width="72" height="72"><h1>Let’s fill your feed</h1><p>Zom’s Feed gathers memes and pictures from public places online and plays them for you, on this computer. No sign-in, no ads.</p></div>
        <section class="card"><h2>1. Whose feed is this?</h2><label>Name<input id="wname" maxlength="30" value="${esc(setup.name ?? 'You')}" autocomplete="off"></label>${presets('wpreset', '', setup.preset)}<p class="hint">You can add more people and change everything later.</p></section>
        <section class="card"><h2>2. What do you like?</h2><div class="chips big">${topics.map(([k, l]) => `<button type="button" class="chip" data-a="wtopic" data-v="${k}" aria-pressed="${setup.topics.has(k)}">${esc(l)}</button>`).join('')}</div>
          <p class="hint">${n ? `That follows ${plural(n, 'place')}: ${esc(picks().map(x => x.name).slice(0, 6).join(', '))}${n > 6 ? ' and more' : ''}.` : 'Pick at least one, or start empty and add your own.'}</p>
          ${topicProfiles().length > 1 ? `<label class="opt"><input type="checkbox" id="wprof" ${setup.profiles ? 'checked' : ''}><span>Make a profile for each one<span class="hint">Adds tabs like ${esc(topicProfiles().slice(0, 3).map(t => t.name).join(', '))} to the feed, next to Everything.</span></span></label>` : ''}</section>
        <div class="row center"><button type="button" class="go bigbtn" data-a="start" ${busy ? 'disabled' : ''}>${busy ? 'Getting things ready…' : n ? 'Start my feed' : 'Start with an empty feed'}</button></div>
        <p class="hint mid">Moving from another computer? <button type="button" class="linkish" data-a="restore">Restore a backup</button><input type="file" id="restore" accept="application/json,.json" hidden></p></div>`;
    },
    review() {
      if (!S.waiting) return `<div class="empty">${ZB.nothing}<h2>Nothing to review</h2><p>${!S.creators.length ? 'Follow something and its posts show up here.' : S.people.some(p => p.mode === 'curated') ? 'New posts that need your OK show up here after the next check.' : 'Everyone gets everything, so nothing waits for you. Make someone’s feed Curated to approve their posts first.'}</p><button class="go" type="button" data-a="${S.creators.length ? 'pull' : 'goto'}" data-id="sources">${S.creators.length ? 'Check now' : 'Find something to follow'}</button></div>`;
      const shown = S.pending, n = S.matching, [it, next] = shown;
      const bar = `<div class="revbar"><div class="chips"><button type="button" class="chip" data-a="rsrc" data-id="" aria-pressed="${!rf.src}">All <span class="num dim">${S.waiting}</span></button>${S.creators.filter(c => c.waiting).map(c => `<button type="button" class="chip" data-a="rsrc" data-id="${esc(c.id)}" aria-pressed="${rf.src === c.id}">${esc(c.name)} <span class="num dim">${c.waiting}</span></button>`).join('')}</div>
        <div class="row"><input class="grow" type="search" id="rq" placeholder="Search waiting posts" value="${esc(rf.q)}" aria-label="Search waiting posts" autocomplete="off">${seg('How to review', 'wall', '', wall ? 'wall' : 'one', [['one', 'One by one'], ['wall', 'Grid']])}</div></div>`;
      if (!it) return `<div class="rev">${bar}<div class="empty"><p>Nothing waiting matches that.</p><button type="button" data-a="rclear">Show everything</button></div></div>`;
      const who = S.people.filter(p => shown.some(x => x.wait.includes(p.id)));
      if (wall) {
        sel = new Set([...sel].filter(id => shown.some(x => x.id === id)));
        const forWho = wallFor(), k = sel.size, rest = shown.length - k;
        return `<div class="pad wideset">${bar}<p class="hint num">${plural(n, 'post')} waiting${n > shown.length ? `, showing the first ${shown.length}` : ''}. Tap the good ones, then approve them.</p>
          <div class="wall rwall">${shown.map(x => `<div class="cellbox"><button type="button" class="cell" data-a="tick" data-id="${esc(x.id)}" aria-pressed="${sel.has(x.id)}" aria-label="${esc((x.text || x.who).slice(0, 80))}">${ZB.thumb(x.media[0], '')}<span class="tickmark">${I.check}</span>${x.flag ? `<span class="flagged" title="${esc(x.flag)}">${I.warn}</span>` : ''}${x.media.length > 1 ? `<span class="many num">${x.media.length}</span>` : ''}</button><button type="button" class="peek" data-a="lookat" data-id="${esc(x.id)}" aria-label="See it bigger">${I.look}</button></div>`).join('')}</div>
          <div class="actbar"><div class="row"><span class="hint">Approve for</span><div class="chips">${chips(who, forWho, 'wallwho')}</div></div>
            <div class="row"><button type="button" class="go" data-a="wallyes" ${k ? '' : 'disabled'}>${I.check}Approve ${k || ''}</button>${k && rest ? `<button type="button" data-a="wallrest">Approve ${k}, skip the other ${rest}</button>` : ''}<button type="button" class="bad" data-a="wallno" ${k ? '' : 'disabled'}>Skip ${k || ''}</button><button type="button" class="ghost" data-a="wallall">${k === shown.length ? 'Pick none' : 'Pick all'}</button></div></div></div>`;
      }
      if (picked?.id !== it.id) picked = { id: it.id, who: [...it.wait] };
      return `<div class="rev">${bar}<p class="hint num">${plural(n, 'post')} ${rf.src || rf.q ? 'match' + (n === 1 ? 'es' : '') : 'waiting'}. Swipe right or press → to approve, left or ← to skip.</p><div class="stack" data-key="${esc(it.id)}-${esc(next?.id || '')}">${next ? card(next, 'under') : ''}${card(it, '')}</div>
        <div class="forwho"><span class="hint">Approve for</span><div class="chips" role="group" aria-label="Approve for">${chips(S.people.filter(p => it.wait.includes(p.id)), picked.who, 'pick')}</div></div>
        <div class="duo"><button type="button" class="bad" data-a="no">${I.x}Skip</button><button type="button" class="go" data-a="yes">${I.check}Approve</button></div>
        ${n > 1 ? `<div class="row bulk"><button type="button" class="ghost" data-a="allyes" data-sure="Approve all ${n}?">Approve all ${n}</button><button type="button" class="ghost bad" data-a="allno" data-sure="Skip all ${n}?">Skip all ${n}</button></div>` : ''}</div>`;
    },
    feeds() {
      const who = sendTo();
      return `<div class="pad"><h1>Feeds</h1>
        <section class="card"><h3>Send something yourself</h3><div class="drop" id="drop"><p>Drop pictures or videos here, paste one, or</p><button type="button" class="go" data-a="choose">Choose files</button><input type="file" id="up" accept="image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm" multiple hidden></div>
          <form class="row" data-f="link"><input class="grow" name="url" type="url" placeholder="Or paste a link to a picture, video or page" aria-label="Link to a picture, video or page" autocomplete="off"><button>Send link</button></form>
          <label>Caption, if you like<input id="ucap" maxlength="300" autocomplete="off"></label>
          <div class="row"><span class="hint">Send to</span><div class="chips">${chips(S.people, who, 'sendto')}</div></div><p class="hint">It goes straight into their feed, with no review.</p></section>
        ${S.people.map(p => `<section class="card"><div class="row"><div class="grow"><h2>${esc(p.name)}</h2><p class="hint num">${p.mode === 'open' ? `Everything${p.prefs.limit ? `, up to ${p.prefs.limit} a day` : ''}. ${plural(p.count, 'post')} in the feed` : `Curated. ${p.today} of ${p.pack} handed out today, ${p.ready} more ready`}, ${p.unseen} not seen yet${p.saved ? `, ${p.saved} saved` : ''}.${p.prefs.autoplay ? ` TV mode, ${p.prefs.autoplay} seconds each.` : ''}</p></div><a class="btn" href="${esc(p.link)}" target="_blank" rel="noopener">${I.ext}Open ${its(p.name)} feed</a></div>
        ${p.items.length ? `<div class="grid">${p.items.map(x => `<div class="tile">${ZB.thumb(x.media[0], 'From ' + x.who)}<div><span class="hint">${esc(x.who)}${x.saved ? '. Saved' : ''}</span><button type="button" class="ghost bad" data-a="takeback" data-id="${esc(x.id)}" data-p="${esc(p.id)}">Take it back</button></div></div>`).join('')}</div>` : `<p class="hint">${p.mode === 'open' ? 'Nothing in this feed right now.' : 'Today’s batch is handed out the first time they open their feed.'}</p>`}</section>`).join('')}</div>`;
    },
    sources() {
      const by = { name: (a, b) => a.name.localeCompare(b.name), saved: (a, b) => b.hearts - a.hearts || b.shared - a.shared, busy: (a, b) => b.added - a.added, new: (a, b) => b.id - a.id, trouble: (a, b) => !!b.error - !!a.error || a.name.localeCompare(b.name) };
      const cs = [...S.creators].filter(c => !srcq || `${c.name} ${c.handle} ${S.kinds[c.type]}`.toLowerCase().includes(srcq.toLowerCase())).sort(by[sort] || by.name), bad = S.creators.filter(c => c.error).length;
      const sug = S.suggested.filter(x => !topic || x.topic === topic);
      return `<div class="pad"><h1>Sources</h1>
        ${S.asks.length ? `<section class="card"><h3>Requests</h3>${S.asks.map(a => `<div class="row"><p class="grow"><b>${esc(a.name)}</b> asked for “${esc(a.what)}”</p><button type="button" data-a="useask" data-id="${esc(a.id)}">Search for it</button><button type="button" class="ghost" data-a="noask" data-id="${esc(a.id)}">Dismiss</button></div>`).join('')}</section>` : ''}
        <form class="card" data-f="find"><h3>Find something to follow</h3><div class="row"><input class="grow" id="handle" name="input" placeholder="A word like capybara, or a link" aria-label="Search, or paste a link or handle" value="${esc(found?.q || '')}" autocapitalize="none" autocomplete="off" spellcheck="false" enterkeyhint="search" required><button class="go">Go</button></div>
          ${found ? `<div class="sug" aria-live="polite">${found.busy ? '<p class="hint">Looking around…</p>' : found.error ? `<p class="err">${esc(found.error)}</p>` : `${found.list.length ? found.list.slice(0, found.all ? 99 : 8).map(offerRow).join('') : '<p class="hint">No communities or accounts found for that. These might still have something:</p>'}${found.list.length > 8 && !found.all ? `<button type="button" class="ghost" data-a="foundall">Show all ${found.list.length}</button>` : ''}${found.more.length && (found.all || found.list.length <= 8) ? `<h4 class="gap">Picture libraries</h4>${found.more.map(offerRow).join('')}` : ''}`}${found.hidden ? `<p class="hint num">${plural(found.hidden, 'more result')} ${found.hidden === 1 ? 'is' : 'are'} 18+. Your house rules leave those out. You can change that in Settings.</p>` : ''}<div><button type="button" class="ghost" data-a="unfind">Clear results</button></div></div>` : ''}
          <details id="d-help"><summary class="hint">What can I paste?</summary><dl class="examples">${S.help.map(([w, d]) => `<dt><code>${esc(w)}</code></dt><dd>${esc(d)}</dd>`).join('')}</dl>
            <p class="hint">Moving from a feed reader? Export your feeds as an OPML file and <button type="button" class="linkish" data-a="opml">add them all at once</button>.</p><input type="file" id="opml" accept=".opml,.xml,text/xml,text/x-opml" hidden>
            <p class="hint">Reddit, Instagram, TikTok, X, Facebook, iFunny, Imgur, 9GAG, Giphy and YouTube only work for people or apps that sign in, so Zom’s Feed can’t read them by itself. A feed bridge you run (see Settings) can bring some of them in, or save a picture from there and send it yourself.</p></details>
          <p class="hint">Zom’s Feed only reads public posts. It never signs in and never follows anyone from your accounts.</p></form>
        ${sug.length && !found ? `<section class="card"><h3>Good places to start</h3><div class="chips"><button type="button" class="chip" data-a="topic" data-v="" aria-pressed="${!topic}">All</button>${Object.entries(S.topics).filter(([k]) => S.suggested.some(x => x.topic === k)).map(([k, l]) => `<button type="button" class="chip" data-a="topic" data-v="${k}" aria-pressed="${topic === k}">${esc(l)}</button>`).join('')}</div><div class="sug ${topic ? '' : 'short'}">${sug.map(offerRow).join('')}</div></section>` : ''}
        ${S.creators.length ? `<section class="card list"><div class="row listhead"><h3 class="grow">Following ${S.creators.length}${bad ? ` <span class="status bad">${plural(bad, 'problem')}</span>` : ''}</h3>${S.creators.length > 5 ? `<input type="search" id="srcq" placeholder="Find in this list" value="${esc(srcq)}" aria-label="Find in this list" autocomplete="off">` : ''}<select id="srcsort" aria-label="Order">${[['name', 'By name'], ['new', 'Newest first'], ['saved', 'Most saved'], ['busy', 'Most posts'], ['trouble', 'Problems first']].map(([v, l]) => `<option value="${v}" ${sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>${cs.map(source).join('') || '<section><p class="hint">Nothing matches that.</p></section>'}</section>` : '<p class="hint">You’re not following anything yet.</p>'}</div>`;
    },
    people() {
      return `<div class="pad"><h1>People</h1>${S.people.map(someone).join('')}
        <form class="card" data-f="person"><h3>Add someone</h3><input name="name" maxlength="30" placeholder="Name, nickname, or a screen like “Living room TV”" aria-label="Name" autocomplete="off" required>
        <p class="hint">Pick a setup. You can change everything after.</p>
        <div class="presets">${Object.entries(S.presets).map(([k, p], n) => `<label class="preset"><input type="radio" name="preset" value="${k}" ${n === 0 ? 'checked' : ''}><b>${esc(p.label)}</b><span class="hint">${esc(p.note)}</span></label>`).join('')}</div><div><button class="go">Add</button></div></form></div>`;
    },
    settings() {
      const R = S.settings, L = S.limits, mb = n => n < 1e6 ? `${Math.round(n / 1e3)} KB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : `${(n / 1e9).toFixed(1)} GB`;
      const num = (k, label, note = '') => `<label>${label}<input type="number" inputmode="numeric" name="${k}" min="${L[k][0]}" max="${L[k][1]}" value="${+R[k]}">${note ? `<span class="hint num">${note}</span>` : ''}</label>`;
      const box = (k, label, note) => `<label class="opt"><input type="checkbox" name="${k}" ${R[k] ? 'checked' : ''}><span><b>${label}</b><span class="hint num">${note}</span></span></label>`;
      return `<div class="pad"><h1>Settings</h1>
        <form class="card" data-f="rules" data-keep><h3>House rules</h3><p class="hint">These apply to new posts as they come in.</p>
          ${box('ads', 'Skip sponsored posts', `${plural(R.adsSkipped, 'post')} skipped so far. Catches #ad, discount codes and “link in bio”.`)}
          ${box('noai', 'Skip posts tagged as made by AI', 'Only catches posts that say so, with tags like #aiart.')}
          ${box('dedupe', 'Skip repeats', `The same picture only shows once, even resized or saved again somewhere else. ${plural(R.repeats, 'repeat')} skipped so far.`)}
          ${box('video', 'Download videos', 'Videos use more space than pictures.')}
          <fieldset><legend><b>Posts a site marks as adult or sensitive</b></legend>
            ${[['drop', 'Never let them in', 'Safest. Best with kids in the house.'], ['hold', 'Hold them for me to review', 'Even for Everything feeds.'], ['mark', 'Let them in for people I choose', 'Only people with “Show adult and sensitive posts” on see them. Search finds adult places too.']].map(([v, l, d]) => `<label class="opt"><input type="radio" name="nsfw" value="${v}" ${R.nsfw === v ? 'checked' : ''}><span><b>${l}</b><span class="hint">${d}</span></span></label>`).join('')}</fieldset>
          <label>Never let in posts with these words<textarea name="block" rows="2" placeholder="Separate words with commas">${esc(R.block)}</textarea><span class="hint num">${plural(R.blockedCount, 'post')} blocked so far. Checks the text and picture descriptions, not words inside a picture.</span></label>
          <div class="row"><button type="button" class="ghost" data-a="light">Add a “keep it light” list</button><span class="hint">Politics, news, violence and adult words.</span></div>
          <label>For Curated feeds, hold posts with these words<textarea name="words" rows="2" placeholder="Separate words with commas">${esc(R.words)}</textarea></label>
          <div class="two">${num('hours', 'Check for new posts every (hours)')}${num('perCheck', 'Most new posts per source, per check', 'Stops one busy source taking over.')}${num('maxAge', 'Skip posts older than (days)')}${num('waitDays', 'Forget posts nobody reviewed after (days)')}${num('videoMax', 'Largest video (MB)')}${num('cap', 'Storage limit (MB)', `Using ${mb(S.used)}. Oldest unsaved posts go first.`)}</div>
          <div><button class="go">Save rules</button></div></form>
        <form class="card" data-f="bridges" data-keep><h3>Feed bridges</h3>
          <p>Instagram, X, Facebook, iFunny, Reddit and similar sites only show posts to people who sign in, so Zom’s Feed can’t read them by itself. If you run a feed bridge on your own server, like <b>RSSHub</b> or <b>RSS-Bridge</b>, it can turn those accounts into feeds. Add its address here, then paste the feed links it makes on the Sources tab.</p>
          <label>Bridge addresses<textarea name="bridges" rows="2" placeholder="http://192.168.1.20:1200" autocapitalize="none" spellcheck="false">${esc(R.bridges.join('\n'))}</textarea><span class="hint">One per line. These are the only places on your own network Zom’s Feed reads from. Any sign-in a site needs is set up in the bridge, not here.</span></label>
          <div><button class="go">Save bridges</button></div></form>
        <form class="card" data-f="ai" data-keep><h3>AI check for kids’ feeds</h3>
          <p>Your own AI server can look at each new picture before it reaches a Curated feed. Anything it isn’t sure about waits for you on the Review tab, with its reason. It runs on your server with <b>Ollama</b> and a model that can see pictures, so nothing is sent anywhere else.</p>
          <label class="opt"><input type="checkbox" name="on" ${R.ai.on ? 'checked' : ''}><span><b>Check new pictures with AI</b><span class="hint num">${plural(R.aiChecked, 'picture')} checked so far, ${plural(R.aiHeld, 'post')} held for you.</span></span></label>
          <div class="two"><label>AI server address<input name="url" value="${esc(R.ai.url)}" placeholder="http://192.168.1.20:11434" autocapitalize="none" autocomplete="off" spellcheck="false"></label>
            <label>Model<input name="model" value="${esc(R.ai.model)}" placeholder="llava" list="aimodels" autocapitalize="none" autocomplete="off" spellcheck="false"><span class="hint">Any Ollama model that can see pictures, like llava, llama3.2-vision, gemma3 or moondream.</span></label></div><datalist id="aimodels">${['llava', 'llama3.2-vision', 'gemma3', 'moondream'].map(m => `<option value="${m}">`).join('')}</datalist>
          <fieldset><legend><b>Who it watches over</b></legend>${[['curated', 'Curated feeds', 'Pictures on their way to a Curated feed wait for you if the AI isn’t sure.'], ['all', 'Everyone', 'Everything feeds wait for you on those pictures too.']].map(([v, l, d]) => `<label class="opt"><input type="radio" name="who" value="${v}" ${R.ai.who === v ? 'checked' : ''}><span><b>${l}</b><span class="hint">${d}</span></span></label>`).join('')}</fieldset>
          <label class="opt"><input type="checkbox" name="hold" ${R.ai.unchecked === 'hold' ? 'checked' : ''}><span><b>Hold what the AI can’t check</b><span class="hint">Videos, GIFs, and pictures it had no answer for wait for you too.</span></span></label>
          <p class="hint">The AI can be wrong. It only holds posts back for you to look at, and never lets anything in by itself.</p>
          <div class="row"><button class="go">Save AI check</button><button type="button" class="ghost" data-a="aitest">Test the connection</button></div></form>
        <section class="card"><h3>Theme</h3>${seg('Theme', 'theme', '', ZB.theme(), [['auto', 'Match my computer'], ['light', 'Light'], ['dark', 'Dark']])}</section>
        <section class="card" id="lock"><h3>Lock this manager</h3>${S.demo ? '<p class="hint">Try it: the demo forgets the PIN when it stops.</p>' : ''}
          <p>${S.pin ? 'The manager asks for a PIN, on this computer and everywhere else. Feeds don’t.' : 'Anyone using this computer can open this page. Set a PIN if that includes your kids.'}</p>
          <form class="row" data-f="pin">${S.pin ? '<input class="pinbox" name="now" type="password" inputmode="numeric" maxlength="12" placeholder="Current PIN" aria-label="Current PIN" autocomplete="off" required>' : ''}<input class="pinbox" name="pin" type="password" inputmode="numeric" maxlength="12" placeholder="${S.pin ? 'New PIN' : '4 to 12 digits'}" aria-label="New PIN" autocomplete="off"><button class="go" name="do" value="set">${S.pin ? 'Change it' : 'Set a PIN'}</button>${S.pin ? '<button name="do" value="off">Turn it off</button><button type="button" class="ghost" data-a="lock">Lock now</button>' : ''}</form></section>
        <section class="card"><h3>Other devices</h3>
          ${S.lan ? `<p>Phones, tablets and TVs on your Wi-Fi can open feed links. To manage from another device, open this link there once:</p>${linkRow(S.managerLink, 'Manager link')}<p class="hint">Keep the manager link to yourself. Anyone with it can change everything.</p>${qrFor === 'mgr' ? qrBox(S.managerLink, 'Point your phone camera here to manage from it.') : ''}<div class="row"><button type="button" class="ghost" data-a="qr" data-id="mgr">${qrFor === 'mgr' ? 'Hide code' : 'Show a code for your phone'}</button><button type="button" class="ghost" data-a="newkey" data-sure="Old link stops working. Sure?">Make a new manager link</button></div>
            ${S.secure ? '' : '<p class="hint">Phones only allow the Share button and keeping the screen on over https. The README shows how to turn that on.</p>'}`
            : `<p>Right now only this computer can open Zom’s Feed. To use feed links on phones, tablets and TVs on your Wi-Fi, start it with <code>--lan</code>:</p><pre>npm start -- --lan</pre>`}</section>
        <section class="card"><h3>Backup</h3><p>Save your people, their feed links, your sources and these rules as one file. Pictures aren’t included.</p>
          <div class="row"><a class="btn" href="/api/backup" download>Download a backup</a><button type="button" class="ghost" data-a="restore">Restore from a backup…</button><input type="file" id="restore" accept="application/json,.json" hidden></div>
          <p class="hint">Keep backups private: they hold everyone’s feed links. Restoring replaces your people, sources and rules with the ones in the file.</p></section>
        <section class="card"><h3>How posts come in</h3><p>Zom’s Feed reads public posts from ${Object.keys(S.kinds).length} kinds of sources. It has no accounts, no passwords and no tokens, so it can’t post, like or follow anything, and it can’t touch your accounts. It won’t open addresses on your own network, except a bridge or AI server you add above.</p>
          <p class="hint">${S.demo ? 'This is the demo, so nothing goes online.' : `Everything is saved on this computer, in ${esc(S.dataDir)}.`} Version ${esc(S.version || '')}.</p></section></div>`;
    },
  };
  const card = (x, cls) => `<article class="memo ${cls}" ${cls ? 'aria-hidden="true"' : ''}>${x.flag ? `<div class="flag">${I.warn}${esc(x.flag)}</div>` : ''}${pics(x.media, x.who)}<div class="txt"><h3>${esc(x.who)}${x.author && x.author !== x.who ? ` <span class="hint">· ${esc(x.author)}</span>` : ''}</h3>${Object.keys(x.from).length ? `<p class="from">${esc(and([...new Set(Object.values(x.from))]))} sent this to ${esc(names(Object.keys(x.from).filter(id => x.wait.includes(id))))}${Object.values(x.notes).length ? `: <span class="note">${Object.values(x.notes).map(n => `“${esc(n)}”`).join(' ')}</span>` : ''}</p>` : ''}${x.text ? `<p class="words">${esc(x.text)}</p>` : ''}<p class="hint">${x.media.length > 1 ? `${x.media.length} pictures, swipe inside to see them. ` : ''}${x.score ? `${plural(x.score, 'like')}. ` : ''}${x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">See the original</a>` : ''}</p></div><div class="stamp y">Approve</div><div class="stamp n">Skip</div></article>`;
  function source(c) {
    const anyCur = c.people.some(id => S.people.find(p => p.id === id)?.mode === 'curated'), more = open === c.id;
    const opts = anyCur ? [['review', 'Review first'], ['auto', 'Auto-approve'], ['paused', 'Paused']] : [['review', 'On'], ['paused', 'Paused']];
    return `<section><div class="row"><div class="grow"><h3>${esc(c.name)}</h3><p class="hint">${esc(S.kinds[c.type] || c.type)}. ${esc(c.handle)}. Checked ${ZB.ago(c.pulled)}${c.last && Date.now() - c.last > 2 * 864e5 ? `, last new post ${ZB.ago(c.last)}` : ''}${c.added ? `, ${plural(c.added, 'post')} so far` : ''}${c.waiting ? `, ${c.waiting} waiting` : ''}.${c.shared ? ` In feeds: ${c.shared}.${c.hearts ? ` Saved ${plural(c.hearts, 'time')}.` : ''}${c.hides ? ` Hidden ${plural(c.hides, 'time')}.` : ''}` : ''}</p></div>${c.trust === 'paused' ? '<span class="status mute">Paused</span>' : c.error ? '<span class="status bad">Problem</span>' : '<span class="status ok">On</span>'}</div>
      ${c.error ? `<p class="err">${esc(c.error)}${c.fails > 2 ? ` It has failed ${c.fails} times in a row, so it’s checked less often.` : ''}</p>` : ''}${c.aiError ? `<p class="err">AI check: ${esc(c.aiError)}</p>` : ''}${c.warn ? `<p class="hint warnline">${I.warn} ${esc(c.warn)}</p>` : ''}
      ${seg(`How posts from ${c.name} are handled`, 'trust', c.id, c.trust === 'auto' && !anyCur ? 'review' : c.trust, opts)}
      <div class="row"><span class="hint">Who gets them</span><div class="chips grow">${chips(S.people, c.people, 'cwho', `data-c="${esc(c.id)}"`)}</div></div>
      ${!c.people.length ? '<p class="hint">Pick who gets these posts.</p>' : c.trust === 'auto' && anyCur ? '<p class="hint">Posts with a warning still wait for you.</p>' : ''}
      ${more ? `<div class="two">
        ${c.sorts ? `<label>Which posts${pick('sort', c.id, c.sort, Object.entries(c.sorts), 'data-cs')}</label>` : ''}
        ${c.likes ? `<label>Only posts with at least this many likes<input type="number" inputmode="numeric" min="0" value="${+c.minScore}" data-cs="minScore" data-id="${esc(c.id)}"><span class="hint">0 takes everything.</span></label>` : ''}
        <label>Most new posts per check<input type="number" inputmode="numeric" min="0" max="50" value="${+c.perCheck}" data-cs="perCheck" data-id="${esc(c.id)}"><span class="hint">0 uses the house rule (${S.settings.perCheck}).</span></label>
        <label>Name<input value="${esc(c.name)}" maxlength="80" data-cs="name" data-id="${esc(c.id)}"></label></div>${everyProfile().length ? `<div class="row"><span class="hint">Profiles it’s in</span><div class="chips grow">${profChips(everyProfile(), q => q.src.includes(c.id), 'cprof', `data-c="${esc(c.id)}"`)}</div></div>` : ''}` : ''}
      <div class="row"><button type="button" class="ghost" data-a="more" data-id="${esc(c.id)}" aria-expanded="${more}">${more ? 'Fewer options' : 'More options'}</button><button type="button" class="ghost" data-a="pullone" data-id="${esc(c.id)}">${I.refresh}Check this one</button>${c.url ? `<a class="btn ghostlink" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${I.ext}Visit</a>` : ''}<span class="grow"></span><button type="button" class="ghost bad" data-a="delcreator" data-id="${esc(c.id)}" data-sure="Stop following?">Remove</button></div></section>`;
  }
  const MODES = { open: ['Everything', 'All posts from their sources, no approval.'], curated: ['Curated', 'You approve posts first. They get one batch a day.'] };
  function someone(p) {
    const more = open === p.id, [from, to] = (p.prefs.quiet || '').split('-');
    const tog = (k, label, note = '') => `<label class="opt"><input type="checkbox" data-pp="${k}" data-id="${esc(p.id)}" ${p.prefs[k] ? 'checked' : ''}><span><b>${label}</b>${note ? `<span class="hint">${note}</span>` : ''}</span></label>`;
    const num = (attr, k, v, min, max) => `<input type="number" inputmode="numeric" min="${min}" max="${max}" value="${+v}" ${attr}="${k}" data-id="${esc(p.id)}">`;
    return `<section class="card"><div class="row"><h2 class="grow">${esc(p.name)}</h2><a href="${esc(p.link)}" target="_blank" rel="noopener">Open ${its(p.name)} feed</a></div>
      ${seg(`Mode for ${p.name}`, 'mode', p.id, p.mode, Object.entries(MODES).map(([v, [l]]) => [v, l]))}<p class="hint">${MODES[p.mode][1]}</p>
      <div class="two">${p.mode === 'open' ? `<label>Most per day${num('data-pp', 'limit', p.prefs.limit, 0, 500)}<span class="hint">0 for no limit.</span></label>` : `<label>Pictures per day${num('data-c', 'pack', p.pack, 1, 200)}</label>`}
        <label>Days kept${num('data-c', 'keep', p.keep, 1, 60)}<span class="hint">Saved ones stay until they’re unsaved.</span></label></div>
      <div><h4>Profiles</h4><div class="chips">${p.profiles.map(q => `<button type="button" class="chip" data-a="prof" data-id="${esc(p.id)}" data-v="${esc(q.id)}" title="${esc([...q.src.map(id => S.creators.find(c => c.id === id)?.name), q.sent && 'Sent memes'].filter(Boolean).join(', '))}">${esc(q.name)}${q.count ? ` <span class="num dim">${q.count}</span>` : ''}</button>`).join('')}<button type="button" class="chip" data-a="prof" data-id="${esc(p.id)}">${I.plus}New profile</button></div><p class="hint gap">Smaller feeds with only the sources you pick, like just the cats. ${p.name === 'You' ? 'You swap' : 'They swap'} between them with the tabs in the feed.</p></div>
      ${more ? `<div class="list prefs">
        <section><h4>Playing</h4><div class="two"><label>Order${pick('order', p.id, p.prefs.order, [['mix', 'Mixed, sources take turns'], ['story', 'Oldest new one first'], ['newest', 'Newest first'], ['top', 'Most liked first'], ['shuffle', 'Shuffle']], 'data-pp')}</label>
          <label>TV mode: seconds per meme${num('data-pp', 'autoplay', p.prefs.autoplay, 0, 120)}<span class="hint">0 to swipe yourself. Videos play to the end.</span></label></div>
          <label class="opt"><input type="checkbox" data-a="quiet" data-id="${esc(p.id)}" ${from ? 'checked' : ''}><span><b>Quiet hours</b><span class="hint">The feed is closed then.</span></span></label>
          ${from ? `<div class="row"><label class="inline">From<input type="time" value="${esc(from.padStart(5, '0'))}" data-q="0" data-id="${esc(p.id)}"></label><label class="inline">until<input type="time" value="${esc(to.padStart(5, '0'))}" data-q="1" data-id="${esc(p.id)}"></label></div>` : ''}
          ${tog('videos', 'Show videos')}${tog('sound', 'Start videos with sound', 'Browsers may keep it off until the first tap.')}</section>
        <section><h4>What they see</h4>${tog('captions', 'Show captions')}${tog('source', 'Show where it’s from')}${p.profiles.length ? tog('all', 'Show Everything next to their profiles', 'Turn it off to only show the profiles.') : ''}${tog('links', 'Links to the original, sharing and downloads', 'Lets them leave Zom’s Feed. Best off for kids.')}${S.settings.nsfw === 'mark' ? tog('adult', 'Show adult and sensitive posts', 'Only for adults.') + (p.prefs.adult ? tog('blur', 'Blur them until tapped') : '') : ''}</section>
        <section><h4>What they can do</h4>${tog('save', 'Save favorites')}${tog('filters', 'Use the live filter', 'Search, pick sources, pictures or videos, change the order.')}${tog('profiles', 'Make and change their own profiles', 'Only with sources they already get. Swapping always works.')}${tog('hide', 'Hide memes and sources they don’t like')}${tog('send', 'Send memes to others in the house', 'Curated feeds still wait for your OK.')}${tog('ask', 'Ask for new sources')}</section>
        ${p.muted.length ? `<section><h4>Sources ${esc(p.name)} hid</h4>${p.muted.map(m => `<div class="row"><span class="grow">${esc(m.name)}</span><button type="button" class="ghost" data-a="unmute" data-id="${esc(p.id)}" data-v="${esc(m.id)}">Show again</button></div>`).join('')}</section>` : ''}
        <section><h4>Start over with a setup</h4>${presets('applypreset', p.id)}</section>
        <section><h4>Name</h4><input value="${esc(p.name)}" maxlength="30" data-c="name" data-id="${esc(p.id)}" aria-label="Name"></section></div>` : ''}
      <label>Feed link${linkRow(p.link, 'Feed link for ' + p.name)}<span class="hint">Anyone with this link sees ${its(p.name)} feed and nothing else. Open it on their device and add it to the home screen.</span></label>
      ${qrFor === p.id ? qrBox(p.link, `Point ${its(p.name)} phone camera here to open the feed.`) : ''}
      <div class="row"><button type="button" class="ghost" data-a="more" data-id="${esc(p.id)}" aria-expanded="${more}">${more ? 'Fewer settings' : 'All settings'}</button><button type="button" class="ghost" data-a="qr" data-id="${esc(p.id)}" aria-expanded="${qrFor === p.id}">${qrFor === p.id ? 'Hide code' : 'Show a code for phones'}</button><button type="button" class="ghost" data-a="relink" data-id="${esc(p.id)}" data-sure="Old link stops working. Sure?">Make a new link</button><span class="grow"></span><button type="button" class="ghost bad" data-a="delperson" data-id="${esc(p.id)}" data-sure="Remove ${esc(p.name)} and their feed?">Remove</button></div></section>`;
  }

  // ---- reviewing ----
  const undoing = r => quiet(act('undo', { id: r.ids }, 'Undone'));
  function drag(card) {
    if (card.dataset.ready) return; card.dataset.ready = '1';
    let x0 = null, dx = 0; const [y, n] = card.querySelectorAll('.stamp'), many = card.querySelectorAll('.pics > *').length > 1;
    const done = () => { dragging = false; if (later) { later = false; draw(); } };
    card.onpointerdown = e => { if ((many && e.target.closest('.pics')) || e.target.closest('a,button')) return; x0 = e.clientX; dragging = true; card.setPointerCapture(e.pointerId); card.classList.remove('back'); };
    card.onpointermove = e => { if (x0 === null) return; dx = e.clientX - x0; card.style.transform = `translateX(${dx}px) rotate(${dx / 24}deg)`; y.style.opacity = Math.min(1, Math.max(0, dx / 90)); n.style.opacity = Math.min(1, Math.max(0, -dx / 90)); };
    card.onpointerup = card.onpointercancel = e => {
      if (x0 === null) return; const d = dx; x0 = null; dx = 0;
      if (e.type === 'pointerup' && Math.abs(d) > 90) { dragging = later = false; return decide(d > 0); }
      card.classList.add('back'); card.style.transform = ''; y.style.opacity = n.style.opacity = 0; done();
    };
  }
  async function decide(ok) {
    const it = S?.pending[0], card = $('.memo:not(.under)'); if (!it || !card || busy) return;
    if (ok && !picked.who.length) { card.classList.add('back'); card.style.transform = ''; return say('Pick at least one person first.'); }
    busy = true; card.classList.add('fly'); card.style.transform = `translateX(${ok ? 120 : -120}%) rotate(${ok ? 12 : -12}deg)`; card.style.opacity = 0;
    await new Promise(r => setTimeout(r, matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 160));
    card.closest('.stack').dataset.key = '';
    await quiet(act('review', { id: it.id, ok, people: picked.who }, r => ok ? `Approved for ${and(r.names.map(you))}` : 'Skipped', () => undoing({ ids: it.id })));
    busy = false; drawTop();
  }
  const many = (ok, what, people) => quiet(act('review_many', { ...what, ok, people }, r => `${ok ? 'Approved' : 'Skipped'} ${plural(r.count, 'post')}`, undoing));
  let wallSel = null; const wallFor = () => wallSel ??= S.people.map(p => p.id);

  // ---- sending your own ----
  const sendTo = () => sendSel ??= S.people.map(p => p.id);
  async function upload(files) {
    const good = [...files].filter(f => /^(image\/(jpeg|png|gif|webp)|video\/(mp4|webm))$/.test(f.type)), small = good.filter(f => f.size <= 60e6); if (!files.length) return;
    if (!small.length) return say(good.length ? 'That file is too big. The limit is 60 MB.' : 'Zom’s Feed can show JPEG, PNG, GIF, WebP, MP4 and WebM files.');
    if (!sendTo().length) return say('Pick at least one person first.');
    const text = $('#ucap')?.value || ''; let n = 0;
    for (const f of small) {
      say(small.length > 1 ? `Sending ${n + 1} of ${small.length}…` : 'Sending…');
      const data = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(f); });
      try { await api('/api/act/upload', { data, people: sendTo(), text }); n++; } catch (e) { say(e.message); return load(); }
    }
    if ($('#ucap')) $('#ucap').value = '';
    load.key = null; await load(); say(`Sent ${n > 1 ? n + ' files ' : ''}to ${names(sendTo())}${small.length < files.length ? `. Skipped ${files.length - small.length} that can’t be shown` : ''}`);
  }

  // ---- finding and following ----
  const flip = (a, v) => a.includes(v) ? a.filter(x => x !== v) : [...a, v];
  const picks = () => S.suggested.filter(x => setup.topics.has(x.topic) && (setup.preset !== 'kid' || x.kid));
  // One profile for each topic picked, with the places that belong to it.
  const topicProfiles = () => Object.entries(S.topics).map(([k, name]) => ({ name, inputs: picks().filter(x => x.topic === k).map(x => x.input) })).filter(t => t.inputs.length);
  const direct = s => /^(~?\/|c\/|!|@|#)|:|^\S+\.\S+$|^(dad ?jokes?|xkcd archive)$/i.test(s) || /^[\w.-]+@[\w.-]+$/.test(s);
  async function find(q) {
    if (direct(q)) return preview(q);
    found = { q, busy: true, list: [], more: [] }; draw();
    try { const r = await api('/api/act/find', { q }); if (found?.q === q) found = { q, list: r.found, more: r.more, hidden: r.hidden }; } catch (e) { found = { q, error: e.message, list: [], more: [] }; }
    draw();
  }
  async function follow(input, more = {}) {
    say('Looking it up…');
    const r = await quiet(act('creator_add', { input, background: true, ...more }, r => r.nobody ? `Added ${r.name}. Pick who gets its posts.` : `Following ${r.name}. Getting its posts…`));
    if (r?.started) { watching = true; load(); } return r;
  }
  // Shows a source's latest pictures before you follow it.
  async function preview(input) {
    look = { input, people: S.people.map(p => p.id), trust: 'review', profiles: [] };
    ZB.open(sheet, `<div class="row"><h3 class="grow">Having a look…</h3><button type="button" class="ghost" data-a="shut" aria-label="Close">${I.x}</button></div><div class="wall">${'<span class="cell wait"></span>'.repeat(6)}</div>`);
    const mine = look; let r; try { r = await api('/api/act/preview', { input }); } catch (e) { r = { error: e.message }; }
    if (look !== mine || !sheet.open) return; look.r = r; drawLook();
  }
  function drawLook() {
    const { r, people, trust } = look, close = `<button type="button" class="ghost" data-a="shut" aria-label="Close">${I.x}</button>`;
    if (r.error) { sheet.innerHTML = `<div class="row"><h3 class="grow">Can’t follow that</h3>${close}</div><p>${esc(r.error)}</p><div><button type="button" data-a="shut">OK</button></div>`; return; }
    if (r.off) { sheet.innerHTML = `<div class="row"><h3 class="grow">${esc(r.name)} is 18+</h3>${close}</div><p>Your house rules leave adult posts out. You can change that in Settings, for the people you choose.</p><div><button type="button" data-a="shut">OK</button></div>`; return; }
    const sorts = everyProfile(S.people.filter(p => people.includes(p.id)));
    const cur = people.some(id => S.people.find(p => p.id === id)?.mode === 'curated');
    const facts = [r.kind, r.week === null ? '' : r.week ? `${plural(r.week, 'post')} with pictures this week` : 'nothing new this week', r.videos ? plural(r.videos, 'video') : '', r.hidden ? `${plural(r.hidden, 'adult post')} left out` : ''].filter(Boolean);
    sheet.innerHTML = `<div class="row"><div class="grow"><h2>${esc(r.name)}</h2><p class="hint">${esc(r.handle)}${r.url ? ` · <a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">Visit</a>` : ''}</p></div>${close}</div><p class="hint num">${esc(facts.join(', '))}.</p>
      ${r.warn ? `<p class="hint warnline">${I.warn} ${esc(r.warn)}</p>` : ''}
      ${r.items.length ? `<div class="wall">${r.items.map(x => `<span class="cell ${x.nsfw ? 'blur' : ''}" title="${esc(x.text)}"><span class="thumb"><img src="${esc(x.src)}" alt="${esc(x.text)}"></span></span>`).join('')}</div>` : `<p>${r.count ? 'Its latest posts are all videos or marked adult, so there are no pictures to show here.' : 'It has no recent posts with pictures. You can still follow it for when it does.'}</p>`}
      ${r.following ? `<p><b>You already follow this one.</b></p>` : `<div class="row"><span class="hint">Who gets it</span><div class="chips">${chips(S.people, people, 'lookwho')}</div></div>${sorts.length ? `<div class="row"><span class="hint">Put it in</span><div class="chips">${profChips(sorts, q => look.profiles.includes(q.id), 'lookprof')}</div></div>` : ''}
      ${cur ? seg('How its posts are handled', 'looktrust', '', trust, [['review', 'Review first'], ['auto', 'Auto-approve']]) : ''}<div class="row"><button type="button" class="go" data-a="lookadd">Follow</button><button type="button" class="ghost" data-a="shut">Not this one</button></div>`}`;
  }

  // Saves one of the settings forms. If something's wrong with it, what was typed stays to be fixed.
  async function saveForm(f, data, msg) { try { await api('/api/act/settings', data); delete f.dataset.dirty; load.key = null; await load(); say(msg); return true; } catch (e) { say(e.message); } }
  // Says whether the AI server answers, and lists the models on it that can see pictures.
  async function testAI(f) { try { const r = await api('/api/act/ai_test', aiForm(f)); say(r.message); const l = $('#aimodels'); if (l && r.models.length) l.innerHTML = r.models.map(m => `<option value="${esc(m)}">`).join(''); } catch (e) { say(e.message); } }
  const aiForm = f => { const d = Object.fromEntries(new FormData(f)); return { on: !!d.on, url: d.url, model: d.model, who: d.who, unchecked: d.hold ? 'hold' : 'allow' }; };

  // ---- profiles ----
  // Every profile in the house as a button, for putting a source in the ones it belongs in.
  const everyProfile = (people = S.people) => people.flatMap(p => p.profiles.map(q => ({ ...q, label: S.people.length > 1 ? `${p.name}: ${q.name}` : q.name, person: p.id })));
  const profChips = (list, on, a, extra = '') => list.map(q => `<button type="button" class="chip" data-a="${a}" data-id="${esc(q.id)}" ${extra} aria-pressed="${on(q)}">${esc(q.label)}</button>`).join('');
  function editProfile(person, id) {
    const p = S.people.find(x => x.id === person), q = p.profiles.find(x => x.id === id); prof = { person, id: q?.id, src: new Set(q?.src || []) };
    const all = [...S.creators].sort((a, b) => a.name.localeCompare(b.name)), has = c => c.people.includes(p.id) && !p.muted.some(m => m.id === c.id), link = q && `${p.link}#p-${q.id}`;
    const some = (list, label) => list.length ? `<div><h4>${label}</h4><div class="chips">${list.map(c => `<button type="button" class="chip" data-a="profsrc" data-id="${esc(c.id)}" aria-pressed="${prof.src.has(c.id)}" title="${esc(S.kinds[c.type] || c.type)}">${esc(c.name)}</button>`).join('')}</div></div>` : '';
    ZB.open(sheet, `<div class="row"><h3 class="grow">${q ? esc(q.name) : `New profile for ${esc(you(p.name))}`}</h3><button type="button" class="ghost" data-a="shut" aria-label="Close">${I.x}</button></div>
      <form class="stackv" data-f="prof"><label>Name<input name="name" maxlength="24" value="${esc(q?.name || '')}" placeholder="Cats, Comics, Work break…" autocomplete="off" required></label>
        ${all.length ? '' : '<p class="hint">You’re not following anything yet. Add some sources first, then sort them into profiles.</p>'}
        ${some(all.filter(has), 'What’s in it')}${some(all.filter(c => !has(c)), `Not in ${its(p.name)} feed yet. Picking one adds it`)}
        <label class="opt"><input type="checkbox" name="sent" ${q?.sent ? 'checked' : ''}><span>What people send ${p.name === 'You' ? 'you' : 'them'}</span></label>
        <label>Order<select name="order">${ZB.ORDERS.map(([v, l]) => `<option value="${v}" ${(q?.order || '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <div class="row"><button class="go">${q ? 'Save' : 'Make profile'}</button><span class="grow"></span>${q ? `<button type="button" class="ghost bad" data-a="delprof" data-sure="Delete it?">Delete</button>` : ''}</div></form>
      ${q ? `<label>Link that opens this profile${linkRow(link, 'Link to ' + q.name)}<span class="hint">Handy for a TV or tablet that always shows the same one.</span></label>` : ''}`);
    if (!q) $('[name=name]', sheet).focus();
  }

  // ---- buttons ----
  const H = {
    goto(b, id) { location.hash = id; }, pull() { pull(); }, pullone(b, id) { pull(id); }, choose() { $('#up').click(); }, restore() { $('#restore').click(); }, opml() { $('#opml').click(); }, shut() { ZB.close(sheet); },
    // review
    yes() { decide(true); }, no() { decide(false); }, allyes() { many(true, { all: { ...rf } }); }, allno() { many(false, { all: { ...rf } }); },
    rsrc(b, id) { rf.src = id; picked = null; sel.clear(); load(); }, rclear() { rf.src = rf.q = ''; load(); },
    pick(b, id) { picked.who = flip(picked.who, id); b.setAttribute('aria-pressed', picked.who.includes(id)); },
    wall(b) { wall = b.dataset.v === 'wall'; mem('review', b.dataset.v); draw(); }, tick(b, id) { sel.has(id) ? sel.delete(id) : sel.add(id); draw(); }, wallall() { sel = sel.size === S.pending.length ? new Set() : new Set(S.pending.map(x => x.id)); draw(); },
    wallwho(b, id) { wallSel = flip(wallFor(), id); draw(); },
    wallyes() { if (!wallFor().length) return say('Pick at least one person first.'); many(true, { ids: [...sel] }, wallFor()); sel.clear(); }, wallno() { many(false, { ids: [...sel] }); sel.clear(); },
    async wallrest() {
      if (!wallFor().length) return say('Pick at least one person first.');
      const good = [...sel], rest = S.pending.map(x => x.id).filter(id => !sel.has(id)); sel.clear();
      try { const a = await api('/api/act/review_many', { ids: good, ok: true, people: wallFor() }), b = await api('/api/act/review_many', { ids: rest, ok: false }); load.key = null; await load(); say(`Approved ${a.count}, skipped ${b.count}`, () => undoing({ ids: [...a.ids, ...b.ids] })); } catch (e) { say(e.message); load(); }
    },
    lookat(b, id) { const x = S.pending.find(p => p.id === id); if (x) ZB.open(sheet, `<div class="row"><h3 class="grow">${esc(x.who)}</h3><button type="button" class="ghost" data-a="shut" aria-label="Close">${I.x}</button></div>${x.flag ? `<p class="hint warnline">${I.warn} ${esc(x.flag)}</p>` : ''}<div class="bigpics">${x.media.map(i => i.kind === 'video' ? `<video src="${esc(i.src)}" controls autoplay muted loop playsinline></video>` : `<img src="${esc(i.src)}" alt="${esc(i.alt)}">`).join('')}</div>${x.text ? `<p class="words">${esc(x.text)}</p>` : ''}${x.link ? `<p><a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">See the original</a></p>` : ''}`); },
    // feeds
    sendto(b, id) { sendSel = flip(sendTo(), id); b.setAttribute('aria-pressed', sendSel.includes(id)); },
    takeback(b, id) { const p = b.dataset.p; quiet(act('takeback', { id, person: p }, `Taken out of ${nameOf(p) === 'You' ? 'your' : nameOf(p) + '’s'} feed`, () => undoing({ ids: id }))); },
    // sources
    trust(b, id) { quiet(act('creator_set', { id, trust: b.dataset.v }, b.dataset.v === 'paused' ? 'Paused. Nothing new comes in from it.' : 'Saved')); },
    cwho(b, id) { const c = S.creators.find(x => x.id === b.dataset.c); quiet(act('creator_set', { id: c.id, people: flip(c.people, id) })); },
    delcreator(b, id) { const c = S.creators.find(x => x.id === id); quiet(act('creator_del', { id }, `Stopped following ${c.name}`)); },
    async quickadd(b) { b.disabled = true; await follow(b.dataset.v); }, preview(b) { preview(b.dataset.v); }, topic(b) { topic = b.dataset.v; draw(); },
    lookwho(b, id) { look.people = flip(look.people, id); drawLook(); }, looktrust(b) { look.trust = b.dataset.v; drawLook(); },
    lookadd() { const { input, people, trust, profiles } = look, ok = everyProfile(S.people.filter(p => people.includes(p.id))).map(q => q.id); ZB.close(sheet); follow(input, { people, trust, profiles: profiles.filter(id => ok.includes(id)) }); },
    unfind() { found = null; draw(); }, foundall() { found.all = true; draw(); },
    useask(b, id) { const q = S.asks.find(a => a.id === id).what.replace(/^(more|some|please|add)\s+/gi, ''); find(q); $('#main').scrollTop = 0; }, noask(b, id) { quiet(act('ask_del', { id })); },
    more(b, id) { open = open === id ? null : id; draw(); }, qr(b, id) { qrFor = qrFor === id ? null : id; draw(); },
    // profiles
    prof(b, id) { editProfile(id, b.dataset.v); }, profsrc(b, id) { const on = !prof.src.has(id); on ? prof.src.add(id) : prof.src.delete(id); b.setAttribute('aria-pressed', on); },
    async delprof() { const p = prof; try { await act('profile', { person: p.person, id: p.id, del: true }); ZB.close(sheet); say('Profile deleted. Its sources are still followed.'); } catch {} },
    cprof(b, id) { const c = b.dataset.c, on = everyProfile().filter(q => q.src.includes(c)).map(q => q.id); quiet(act('creator_set', { id: c, profiles: flip(on, id) }, 'Saved')); },
    lookprof(b, id) { look.profiles = flip(look.profiles, id); b.setAttribute('aria-pressed', look.profiles.includes(id)); },
    // people
    mode(b, id) { const p = S.people.find(x => x.id === id), v = b.dataset.v; if (p.mode !== v) quiet(act('person_set', { id, mode: v }, v === 'open' ? `${p.name} now gets everything` : `New posts for ${p.name} now wait for your OK`)); },
    applypreset(b, id) { const p = S.people.find(x => x.id === id); quiet(act('person_set', { id, preset: b.dataset.v }, `${p.name} is set up as ${S.presets[b.dataset.v].label}`)); },
    unmute(b, id) { quiet(act('person_set', { id, unmute: b.dataset.v }, 'They’ll see it again')); },
    relink(b, id) { quiet(act('person_set', { id, relink: true }, 'New link made. The old one no longer works.')); },
    delperson(b, id) { const p = S.people.find(x => x.id === id); quiet(act('person_del', { id }, `Removed ${p.name}`)); },
    quiet(b, id) { quiet(act('person_set', { id, prefs: { quiet: b.checked ? '21:00-07:00' : '' } }, b.checked ? 'Quiet hours are on' : 'Always open')); },
    // settings
    light() { const t = $('textarea[name=block]'), have = t.value.split(',').map(s => s.trim()).filter(Boolean); t.value = [...new Set([...have, ...S.lightWords.split(',').map(s => s.trim())])].join(', '); t.form.dataset.dirty = '1'; say('Added. Press Save rules to keep them.'); },
    aitest(b) { say('Asking your AI server…'); testAI(b.closest('form')); },
    theme(b) { ZB.setTheme(b.dataset.v); draw(); }, async copy(b) { say(await ZB.copy(b.dataset.v) ? 'Copied' : 'Couldn’t copy. Select the text and copy it instead.'); },
    async lock() { await quiet(api('/api/lock', {})); location.reload(); }, async newkey() { try { await api('/api/newkey', {}); load.key = null; await load(); say('New manager link made. The old one no longer works.'); } catch (e) { say(e.message); } },
    // first run
    wpreset(b) { setup.name = $('#wname').value; setup.preset = b.dataset.v; draw(); }, wtopic(b) { setup.name = $('#wname').value; const v = b.dataset.v; setup.topics.has(v) ? setup.topics.delete(v) : setup.topics.add(v); draw(); },
    async start() {
      busy = true; const name = $('#wname').value.trim() || 'You', inputs = picks().map(x => x.input); draw();
      try { const r = await api('/api/act/start', { name, preset: setup.preset, inputs, ...(setup.profiles && topicProfiles().length > 1 && { profiles: topicProfiles() }) }); watching = inputs.length > 0; location.hash = setup.preset === 'kid' || setup.preset === 'teen' ? 'review' : 'feeds'; busy = false; load.key = null; await load(); say(r.skipped.length ? `Following ${r.added.length}. ${plural(r.skipped.length, 'place')} didn’t answer, so try ${r.skipped.length === 1 ? 'it' : 'them'} later from Sources.` : inputs.length ? `Following ${r.added.length} places. Memes are on their way.` : `${name === 'You' ? 'Your' : name + '’s'} feed is ready. Now find something to follow.`); if (!inputs.length) location.hash = 'sources'; }
      catch (e) { busy = false; draw(); say(e.message); }
    },
  };
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    // Buttons that can't be undone ask once more.
    if (b.dataset.sure && sure !== b) { sure = b; b.dataset.was = b.innerHTML; b.textContent = b.dataset.sure; b.classList.add('sure'); setTimeout(() => { if (sure === b) sure = null; if (b.isConnected) { b.innerHTML = b.dataset.was; b.classList.remove('sure'); } }, 4000); return; }
    sure = null; H[b.dataset.a]?.(b, b.dataset.id);
  });
  document.addEventListener('change', e => {
    const t = e.target, f = t.files?.[0], id = t.dataset.id;
    if (t.closest('[data-keep]')) t.closest('[data-keep]').dataset.dirty = '1';
    if (t.id === 'up') { upload(t.files).then(() => { t.value = ''; }); return; }
    if (t.id === 'opml' && f) return f.text().then(text => quiet(act('opml', { text }, r => { watching = true; return `Adding ${plural(r.added.length, 'feed')}${r.skipped.length ? `. Skipped ${r.skipped.length}: ${r.skipped.slice(0, 3).join('; ')}` : ''}`; })));
    if (t.id === 'restore' && f) return f.text().then(text => quiet(act('restore', { backup: text }, r => `Restored ${plural(r.people, 'person', 'people')} and ${plural(r.sources, 'source')}`)));
    if (t.id === 'wprof') { setup.profiles = t.checked; return; }
    if (t.id === 'srcsort') { sort = t.value; mem('sort', sort); t.blur(); return draw(); }
    if (t.dataset.q) { const both = [...document.querySelectorAll(`[data-q][data-id="${id}"]`)].map(i => i.value); if (both.every(Boolean)) quiet(act('person_set', { id, prefs: { quiet: both.join('-') } }, both[0] === both[1] ? 'Those are the same time, so the feed stays open' : 'Saved')); return; }
    if (t.dataset.c) return quiet(act('person_set', { id, [t.dataset.c]: t.value }, 'Saved'));
    if (t.dataset.pp) return quiet(act('person_set', { id, prefs: { [t.dataset.pp]: t.type === 'checkbox' ? t.checked : t.value } }, 'Saved'));
    if (t.dataset.cs) return quiet(act('creator_set', { id, [t.dataset.cs]: t.value }, 'Saved'));
  });
  // Redraws while someone types in a search box, and puts the cursor back where it was.
  const typing = (t, then) => { clearTimeout(typing.t); typing.t = setTimeout(async () => { const { id, selectionStart: at } = t, on = document.activeElement === t; t.blur(); await then(); if (on) { const n = $('#' + id); n?.focus(); n?.setSelectionRange(at, at); } }, 250); };
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.closest('[data-keep]')) t.closest('[data-keep]').dataset.dirty = '1';
    if (t.id === 'rq') { rf.q = t.value; typing(t, load); } if (t.id === 'srcq') { srcq = t.value; typing(t, draw); }
  });
  const dropping = e => tab === 'feeds' && [...(e.dataTransfer?.types || [])].includes('Files');
  document.addEventListener('dragover', e => { if (dropping(e)) { e.preventDefault(); $('#drop')?.classList.add('over'); } });
  document.addEventListener('dragleave', e => { if (!e.relatedTarget) $('#drop')?.classList.remove('over'); });
  document.addEventListener('drop', e => { if (!dropping(e)) return; e.preventDefault(); $('#drop')?.classList.remove('over'); upload(e.dataTransfer.files); });
  document.addEventListener('paste', e => { const files = [...(e.clipboardData?.files || [])]; if (tab === 'feeds' && files.length) { e.preventDefault(); upload(files); } });
  document.addEventListener('submit', async e => {
    const f = e.target; if (!f.dataset.f) return; e.preventDefault();
    const d = Object.fromEntries(new FormData(f)); document.activeElement?.blur();
    if (f.dataset.f === 'person') quiet(act('person_add', { name: d.name, preset: d.preset }, r => `${r.name} has a feed. Send them their link from here.`));
    if (f.dataset.f === 'rules') saveForm(f, { ...d, ads: !!d.ads, noai: !!d.noai, dedupe: !!d.dedupe, video: !!d.video }, 'Rules saved');
    if (f.dataset.f === 'bridges') saveForm(f, { bridges: d.bridges }, 'Bridges saved');
    if (f.dataset.f === 'ai') saveForm(f, { ai: aiForm(f) }, d.on && !d.url.trim() ? 'Saved, but it needs the server’s address to work' : d.on ? 'The AI check is on. Testing it…' : 'AI check saved').then(ok => ok && d.on && d.url.trim() && testAI(f));
    if (f.dataset.f === 'prof') {
      const p = prof; try { await act('profile', { person: p.person, id: p.id, name: d.name, src: [...p.src], sent: !!d.sent, order: d.order }); if (prof === p) ZB.close(sheet); say(p.id ? 'Saved' : `${d.name.trim()} is in ${nameOf(p.person) === 'You' ? 'your' : nameOf(p.person) + '’s'} feed now`); } catch {}
    }
    if (f.dataset.f === 'find' && d.input.trim()) find(d.input.trim());
    if (f.dataset.f === 'link' && d.url.trim()) { say('Getting it…'); const cap = $('#ucap'); if (await quiet(act('send_link', { url: d.url, people: sendTo(), text: cap.value }, `Sent to ${names(sendTo())}`))) { const i = $('[name=url]'), c = $('#ucap'); if (i) i.value = ''; if (c) c.value = ''; } }
    if (f.dataset.f === 'pin') {
      const off = e.submitter?.value === 'off'; if (!off && !d.pin) return say('Type the new PIN first.');
      try { await api('/api/pin', { now: d.now, pin: off ? '' : d.pin }); load.key = null; await load(); say(off ? 'The PIN is off' : 'The PIN is set'); } catch (er) { say(er.message); }
    }
  });
  document.addEventListener('keydown', e => {
    if (tab !== 'review' || wall || sheet.open || e.target.closest?.('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); decide(true); } if (e.key === 'ArrowLeft') { e.preventDefault(); decide(false); }
  });
  // Checking runs on the computer in the background. The page follows along and says how it went.
  async function pull(id) { try { await api('/api/act/pull', { background: true, ...(id && { id }) }); } catch (e) { return say(e.message); } watching = true; await load(); }
  function report() {
    const r = S.lastResult; if (!r) return; const trouble = r.problems ? `${plural(r.problems, 'source')} had a problem, see Sources.` : '';
    say(r.error ? r.error : r.name && !r.added ? (r.problems ? `${r.name} had a problem, see Sources.` : `No new posts with pictures from ${r.name} yet.`) : r.added ? `${plural(r.added, 'new post')} came in. ${trouble}` : trouble ? `Nothing new. ${trouble}` : 'Nothing new right now');
  }
  $('#check').addEventListener('click', () => pull());
  addEventListener('hashchange', () => { const was = tab; route(); if (was === tab) return; picked = open = null; draw(); $('#main').scrollTop = 0; });
  addEventListener('focusout', () => setTimeout(() => { if (!document.activeElement?.matches('input,textarea,select')) draw(); }, 150));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  setInterval(drawTop, 60000);
  route(); load();
})();
