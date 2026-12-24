// Sources and settings on the phone. A smaller manager: one person, so no people, review or links.
(() => {
  const { $, esc, plural, api, say, ic } = ZB;
  const I = {
    warn: ic('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h0"/>'),
    x: ic('<path d="M18 6 6 18M6 6l12 12"/>'), ext: ic('<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>'),
    refresh: ic('<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>'),
  };
  const NAMES = { sources: 'Sources', settings: 'Settings' }, sheet = $('#sheet');
  let S = null, tab = 'sources', busy = false, open = null, topic = '', found = null, srcq = '', look = null, sure = null;
  const picked = new Set(['memes', 'cats', 'comics']); let each = true;        // the first visit
  const me = () => S.people[0], quiet = p => p.catch(() => {});

  async function load() { S = await api('/api/state'); draw(); }
  async function act(name, data = {}, msg) {
    try { const r = await api('/api/act/' + name, data); await load(); if (msg) say(typeof msg === 'function' ? msg(r) : msg); return r; }
    catch (e) { await quiet(load()); say(e.message); throw e; }
  }
  function draw() {
    if (!S) return;
    const m = $('#main'), fresh = !S.people.length; if (m.contains(document.activeElement) && document.activeElement.matches('input:not([type=checkbox]):not([type=radio]),textarea')) return;
    $('#back').hidden = fresh; $('#tabs').innerHTML = fresh ? '' : Object.entries(NAMES).map(([k, n]) => `<a href="#${k}" data-a="tab" data-v="${k}" ${tab === k ? 'aria-current="page"' : ''}>${n}</a>`).join('');
    const y = m.scrollTop, opened = [...m.querySelectorAll('details[open]')].map(d => d.id);
    m.innerHTML = fresh ? V.welcome() : V[tab](); for (const id of opened) { const d = document.getElementById(id); if (d) d.open = true; } m.scrollTop = y;
  }

  // ---- small pieces ----
  const chip = (a, v, label, on, extra = '') => `<button type="button" class="chip" data-a="${a}" data-v="${esc(v)}" ${extra} aria-pressed="${on}">${label}</button>`;
  const select = (attr, cur, opts) => `<select ${attr}>${opts.map(([v, l]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const number = (attr, v, min, max) => `<input type="number" inputmode="numeric" min="${min}" max="${max}" value="${+v}" ${attr}>`;
  const box = (attr, on, label, note = '') => `<label class="opt"><input type="checkbox" ${attr} ${on ? 'checked' : ''}><span><b>${label}</b>${note ? `<span class="hint num">${note}</span>` : ''}</span></label>`;
  const close = `<button type="button" class="ghost" data-a="shut" aria-label="Close">${I.x}</button>`;
  const following = input => { const s = input.toLowerCase(), short = s.replace(/@[\w.-]+$/, ''); return S.creators.some(c => { const h = (c.handle || '').toLowerCase(); return h === s || h === '@' + s || (s[0] === '#' && h.startsWith(short + '@')) || c.ref?.toLowerCase() === s; }); };
  const offer = x => `<div class="sugi"><div class="grow"><b>${esc(x.name)}</b> <span class="hint">${esc(x.where)}</span>${x.adult ? ' <span class="status warn">Adult</span>' : ''}<p class="hint">${esc(x.note)}</p></div>${following(x.input) ? '<span class="status mute">Following</span>' : `<button type="button" class="ghost" data-a="preview" data-v="${esc(x.input)}">Look</button><button type="button" data-a="add" data-v="${esc(x.input)}">Add</button>`}</div>`;
  const allowed = () => S.settings.nsfw !== 'drop';
  const picks = () => S.suggested.filter(x => picked.has(x.topic));
  const profiles = () => Object.entries(S.topics).map(([k, name]) => ({ name, inputs: picks().filter(x => x.topic === k).map(x => x.input) })).filter(t => t.inputs.length);

  const V = {
    welcome() {
      const n = picks().length, tabs = profiles();
      return `<div class="pad"><div class="hero"><img src="/assets/icon.svg" alt="" width="72" height="72"><h1>Let’s fill your feed</h1><p>Zom’s Feed gathers memes and pictures from public places online and plays them for you. No sign-in, no ads, and everything stays on this phone.</p></div>
        <section class="card"><h2>What do you like?</h2><div class="chips big">${Object.entries(S.topics).map(([k, l]) => chip('topicpick', k, esc(l), picked.has(k))).join('')}</div>
          <p class="hint">${n ? `That follows ${plural(n, 'place')}: ${esc(picks().map(x => x.name).slice(0, 6).join(', '))}${n > 6 ? ' and more' : ''}.` : 'Pick at least one, or start empty and add your own.'}</p>
          ${tabs.length > 1 ? box('id="each"', each, 'Make a profile for each one', `Adds tabs like ${esc(tabs.slice(0, 3).map(t => t.name).join(', '))} to your feed, next to Everything.`) : ''}</section>
        <div class="row center"><button type="button" class="go bigbtn" data-a="start" ${busy ? 'disabled' : ''}>${busy ? 'Getting things ready…' : n ? 'Start my feed' : 'Start with an empty feed'}</button></div>
        <p class="hint mid">Already use Zom’s Feed? <button type="button" class="linkish" data-a="restore">Bring your sources over</button> with a backup file.<input type="file" id="restore" accept="application/json,.json" hidden></p></div>`;
    },
    sources() {
      const sug = S.suggested.filter(x => !topic || x.topic === topic), bad = S.creators.filter(c => c.error).length;
      const list = [...S.creators].filter(c => !srcq || `${c.name} ${c.handle} ${S.kinds[c.type]}`.toLowerCase().includes(srcq.toLowerCase())).sort((a, b) => !!b.error - !!a.error || a.name.localeCompare(b.name));
      return `<div class="pad"><form class="card" data-f="find"><h3>Find something to follow</h3><div class="row"><input class="grow" id="handle" name="input" placeholder="A word like capybara, or a link" aria-label="Search, or paste a link or handle" value="${esc(found?.q || '')}" autocapitalize="none" autocomplete="off" spellcheck="false" enterkeyhint="search" required><button class="go">Go</button></div>
          ${found ? `<div class="sug" aria-live="polite">${found.busy ? '<p class="hint">Looking around…</p>' : found.error ? `<p class="err">${esc(found.error)}</p>` : `${found.list.length ? found.list.slice(0, found.all ? 99 : 8).map(offer).join('') : '<p class="hint">No communities or accounts found for that. These might still have something:</p>'}${found.list.length > 8 && !found.all ? `<button type="button" class="ghost" data-a="all">Show all ${found.list.length}</button>` : ''}${found.more.length && (found.all || found.list.length <= 8) ? `<h4 class="gap">Picture libraries</h4>${found.more.map(offer).join('')}` : ''}`}${found.hidden ? `<p class="hint num">${plural(found.hidden, 'more result')} ${found.hidden === 1 ? 'is' : 'are'} 18+. <button type="button" class="linkish" data-a="grown" data-then="find">Show 18+</button></p>` : ''}<div><button type="button" class="ghost" data-a="unfind">Clear results</button></div></div>` : ''}
          <details id="d-help"><summary class="hint">What can I paste?</summary><dl class="examples">${S.help.map(([w, d]) => `<dt><code>${esc(w)}</code></dt><dd>${esc(d)}</dd>`).join('')}</dl>
            <p class="hint">Moving from a feed reader? Export your feeds as an OPML file and <button type="button" class="linkish" data-a="opml">add them all at once</button>.</p><input type="file" id="opml" accept=".opml,.xml,text/xml,text/x-opml" hidden></details>
          <p class="hint">Reddit, Instagram, TikTok, X, iFunny and similar apps only work for people who sign in, so Zom’s Feed can’t read them. When you see a good one there, use their Share button and pick Zom’s Feed to add it to your feed.</p></form>
        ${S.creators.length ? `<section class="card list"><div class="row listhead"><h3 class="grow">Following ${S.creators.length}${bad ? ` <span class="status bad">${plural(bad, 'problem')}</span>` : ''}</h3>${S.creators.length > 8 ? `<input type="search" id="srcq" placeholder="Find in this list" value="${esc(srcq)}" aria-label="Find in this list" autocomplete="off">` : ''}</div>${list.map(source).join('') || '<section><p class="hint">Nothing matches that.</p></section>'}</section>` : '<p class="hint">You’re not following anything yet.</p>'}
        ${sug.length && !found ? `<section class="card"><h3>Good places to start</h3><div class="chips">${chip('topic', '', 'All', !topic)}${Object.entries(S.topics).map(([k, l]) => chip('topic', k, esc(l), topic === k)).join('')}</div><div class="sug">${sug.map(offer).join('')}</div></section>` : ''}</div>`;
    },
    settings() {
      const R = S.settings, L = S.limits, p = me(), f = p.prefs, [from, to] = (f.quiet || '').split('-'), size = n => n < 1e9 ? `${Math.round(n / 1e6)} MB` : `${(n / 1e9).toFixed(1)} GB`;
      const rule = k => `data-rule="${k}"`, pref = k => `data-pref="${k}"`, num = (k, label, note = '') => `<label>${label}${number(rule(k), R[k], ...L[k])}${note ? `<span class="hint num">${note}</span>` : ''}</label>`;
      return `<div class="pad"><section class="card"><h3>My feed</h3>
          <div class="two"><label>Order${select(pref('order'), f.order, ZB.ORDERS.slice(1))}</label><label>Days kept${number('data-me="keep"', p.keep, 1, 60)}<span class="hint">Saved ones stay until they’re unsaved.</span></label>
          <label>Most per day${number(pref('limit'), f.limit, 0, 500)}<span class="hint">0 for no limit.</span></label></div>
          ${box(pref('videos'), f.videos, 'Show videos')}${box(pref('sound'), f.sound, 'Start videos with sound')}${box(pref('captions'), f.captions, 'Show captions')}${box(pref('source'), f.source, 'Show where it’s from')}${p.profiles.length ? box(pref('all'), f.all, 'Show Everything next to your profiles') : ''}
          ${box('id="quiet"', from, 'Quiet hours', 'Your feed is closed then. Good for bedtime.')}${from ? `<div class="row"><label class="inline">From<input type="time" value="${esc(from.padStart(5, '0'))}" data-q></label><label class="inline">until<input type="time" value="${esc(to.padStart(5, '0'))}" data-q></label></div>` : ''}
          ${p.muted.length ? `<h4>Sources you hid</h4>${p.muted.map(m => `<div class="row"><span class="grow">${esc(m.name)}</span><button type="button" data-a="unmute" data-v="${esc(m.id)}">Show again</button></div>`).join('')}` : ''}</section>
        <section class="card"><h3>Looking for new ones</h3><p class="hint">Zom’s Feed looks when it’s open, never in the background.</p>
          ${box('id="wifi"', S.phone.wifi, 'Only by itself on Wi-Fi', 'On mobile data it waits until you ask.')}${box(rule('video'), R.video, 'Download videos', 'Videos use more space and data than pictures.')}
          <div class="two">${num('hours', 'Look every (hours)')}${num('perCheck', 'Most new ones per source')}${num('maxAge', 'Skip posts older than (days)')}${num('videoMax', 'Largest video (MB)')}${num('cap', 'Storage limit (MB)', `Using ${size(S.used)}. Oldest unsaved ones go first.`)}</div></section>
        <section class="card"><h3>What to leave out</h3>
          ${box(rule('ads'), R.ads, 'Sponsored posts', `${plural(R.adsSkipped, 'post')} skipped so far.`)}${box(rule('noai'), R.noai, 'Posts tagged as made by AI', 'Only catches posts that say so.')}${box(rule('dedupe'), R.dedupe, 'Repeats', `Even when resized or saved again. ${plural(R.repeats, 'repeat')} skipped so far.`)}
          <label>Posts with these words<textarea rows="2" ${rule('block')} placeholder="Separate words with commas" autocapitalize="none">${esc(R.block)}</textarea><span class="hint num">${plural(R.blockedCount, 'post')} left out so far. Checks the text, not words inside a picture.</span></label>
          <div><button type="button" class="ghost" data-a="light">Add politics, news and violence</button></div></section>
        <section class="card"><h3>18+</h3>
          ${box('id="adult"', allowed(), 'Show adult posts', allowed() ? 'Search finds adult places too, and there’s an 18+ topic under Good places to start.' : 'Off, so posts marked adult or sensitive are left out, and search skips adult places.')}${allowed() ? box(pref('blur'), f.blur, 'Blur them until I tap') : ''}
          <p class="hint">Anything adult that hints at someone under 18 is always left out.</p></section>
        <section class="card"><h3>Theme</h3><div class="seg" role="group" aria-label="Theme">${[['auto', 'Match my phone'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => `<button type="button" data-a="theme" data-v="${v}" aria-pressed="${ZB.theme() === v}">${l}</button>`).join('')}</div></section>
        <section class="card"><h3>Backup</h3><p>Your setup only lives on this phone, so removing the app removes it too. Save your sources, profiles and settings as a file to keep them. Pictures aren’t included.</p>
          <div class="row"><button type="button" data-a="backup">Save a backup</button><button type="button" class="ghost" data-a="restore">Restore one</button><input type="file" id="restore" accept="application/json,.json" hidden></div><p class="hint">Backups from Zom’s Feed on a computer work too. Restoring replaces your sources and settings.</p></section>
        <section class="card"><h3>About</h3><p>Zom’s Feed reads public posts from ${Object.keys(S.kinds).length} kinds of sources, straight from this phone. There’s no account, no server in between, no ads and no tracking. It can’t post, like or follow anything for you.</p><p class="hint">Version ${esc(S.version)}, by ZomBeatz Media.</p></section></div>`;
    },
  };
  function source(c) {
    const more = open === c.id, set = k => `data-src="${k}" data-id="${esc(c.id)}"`;
    return `<section><div class="srcline"><div class="grow"><h3>${esc(c.name)}</h3><p class="hint">${esc(S.kinds[c.type] || c.type)}${c.adult ? ', 18+' : ''}${c.trust === 'paused' ? '. Paused' : c.adult && !allowed() ? '. Off while adult posts are off' : c.pulled ? `. Checked ${ZB.ago(c.pulled)}${c.last && Date.now() - c.last > 2 * 864e5 ? `, last new one ${ZB.ago(c.last)}` : ''}` : ''}</p></div><label class="switch"><input type="checkbox" role="switch" ${set('trust')} ${c.trust === 'paused' ? '' : 'checked'} aria-label="${esc(c.name)} is on"><span></span></label></div>
      ${c.error ? `<p class="err">${esc(c.error)}</p>` : ''}${c.warn ? `<p class="hint warnline">${I.warn} ${esc(c.warn)}</p>` : ''}
      ${more ? `<p class="hint num">${esc(c.handle)}. ${plural(c.added || 0, 'post')} so far${c.hearts ? `, ${c.hearts} saved` : ''}${c.hides ? `, ${c.hides} hidden` : ''}.</p><div class="two">${c.sorts ? `<label>Which posts${select(set('sort'), c.sort, Object.entries(c.sorts))}</label>` : ''}
        ${c.likes ? `<label>Only with at least this many likes${number(set('minScore'), c.minScore, 0, 1e6)}</label>` : ''}<label>Most new ones per check${number(set('perCheck'), c.perCheck, 0, 50)}<span class="hint">0 uses the setting for everything (${S.settings.perCheck}).</span></label>
        <label>Name<input value="${esc(c.name)}" maxlength="80" ${set('name')}></label></div>${me().profiles.length ? `<div class="row"><span class="hint">Profiles it’s in</span><div class="chips grow">${me().profiles.map(q => chip('prof', q.id, esc(q.name), q.src.includes(c.id), `data-id="${esc(c.id)}"`)).join('')}</div></div>` : ''}` : ''}
      <div class="row"><button type="button" class="ghost" data-a="more" data-v="${esc(c.id)}" aria-expanded="${more}">${more ? 'Less' : 'More'}</button>${more ? `<button type="button" class="ghost" data-a="pullone" data-v="${esc(c.id)}">${I.refresh}Check it</button>${c.url ? `<a class="btn ghostlink" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${I.ext}Visit</a>` : ''}<span class="grow"></span><button type="button" class="ghost bad" data-a="del" data-v="${esc(c.id)}" data-sure="Stop following?">Remove</button>` : ''}</div></section>`;
  }

  // ---- finding and following ----
  const direct = s => /^(~?\/|c\/|!|@|#)|:|^\S+\.\S+$|^(dad ?jokes?|xkcd archive)$/i.test(s) || /^[\w.-]+@[\w.-]+$/.test(s);
  async function find(q) {
    if (direct(q)) return preview(q);
    found = { q, busy: true, list: [], more: [] }; draw();
    try { const r = await api('/api/act/find', { q }); if (found?.q === q) found = { q, list: r.found, more: r.more, hidden: r.hidden }; } catch (e) { found = { q, error: e.message, list: [], more: [] }; }
    draw();
  }
  const follow = (input, more = {}) => { say('Looking it up…'); return quiet(act('creator_add', { input, background: true, ...more }, r => `Following ${r.name}. Getting its posts…`)); };
  async function preview(input, shared) {
    const mine = look = { input, profiles: [] }, one = shared ? '<button type="button" class="ghost" data-a="addone">Only add its picture</button>' : '';
    ZB.open(sheet, `<div class="row"><h3 class="grow">Having a look…</h3>${close}</div><div class="wall">${'<span class="cell wait"></span>'.repeat(6)}</div>`);
    let r; try { r = await api('/api/act/preview', { input }); } catch (e) { r = { error: e.message }; }
    if (look !== mine || !sheet.open) return;
    if (r.error) { sheet.innerHTML = `<div class="row"><h3 class="grow">Can’t follow that</h3>${close}</div><p>${esc(r.error)}</p><div class="row"><button type="button" data-a="shut">OK</button>${one}</div>`; return; }
    if (r.off) { sheet.innerHTML = `<div class="row"><h3 class="grow">${esc(r.name)} is 18+</h3>${close}</div><p>Adult posts are turned off right now.</p><div class="row"><button type="button" class="go" data-a="grown" data-then="look">Turn them on</button><button type="button" class="ghost" data-a="shut">Not now</button></div>`; return; }
    const facts = [r.kind, r.week === null ? '' : r.week ? `${plural(r.week, 'post')} with pictures this week` : 'nothing new this week', r.videos ? plural(r.videos, 'video') : '', r.hidden ? `${plural(r.hidden, 'adult post')} left out` : ''].filter(Boolean), tabs = me()?.profiles || [];
    sheet.innerHTML = `<div class="row"><div class="grow"><h2>${esc(r.name)}</h2><p class="hint">${esc(r.handle)}${r.url ? ` · <a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">Visit</a>` : ''}</p></div>${close}</div><p class="hint num">${esc(facts.join(', '))}.</p>${r.warn ? `<p class="hint warnline">${I.warn} ${esc(r.warn)}</p>` : ''}
      ${r.items.length ? `<div class="wall">${r.items.map(x => `<span class="cell ${x.nsfw && me()?.prefs.blur !== false ? 'blur' : ''}"><span class="thumb"><img src="${esc(x.src)}" alt="${esc(x.text)}"></span></span>`).join('')}</div>` : `<p>${r.count ? 'Its latest posts are all videos or marked adult, so there are no pictures to show here.' : 'It has no recent posts with pictures. You can still follow it for when it does.'}</p>`}
      ${r.following ? `<p><b>You already follow this one.</b></p>${one && `<div>${one}</div>`}` : `${tabs.length ? `<div class="row"><span class="hint">Put it in</span><div class="chips">${tabs.map(q => chip('lookprof', q.id, esc(q.name), false)).join('')}</div></div>` : ''}<div class="row"><button type="button" class="go" data-a="lookadd">Follow</button>${one || '<button type="button" class="ghost" data-a="shut">Not this one</button>'}</div>`}`;
  }

  // Adult posts are off until you say you're an adult. After that, it carries on with what you were doing.
  function askAge(then, input) {
    ZB.open(sheet, `<div class="row"><h3 class="grow">Are you 18 or older?</h3>${close}</div><p>Turning this on lets in posts with nudity and sex, and helps you search for them. They stay blurred until you tap, and you can turn it off again in Settings.</p>
      <div class="row"><button type="button" class="go" data-a="isgrown" data-then="${then || ''}" data-v="${esc(input || '')}">Yes, I’m 18 or older</button><button type="button" class="ghost" data-a="shut">No</button></div>`);
  }

  // ---- buttons ----
  const flip = (a, v) => a.includes(v) ? a.filter(x => x !== v) : [...a, v], swap = v => { tab = v; open = null; location.replace('#' + v); draw(); $('#main').scrollTop = 0; };
  const H = {
    tab: (b, e) => { e.preventDefault(); swap(b.dataset.v); }, shut: () => { look = null; ZB.close(sheet); }, restore: () => $('#restore').click(), opml: () => $('#opml').click(),
    add: async b => { b.disabled = true; await follow(b.dataset.v); }, preview: b => preview(b.dataset.v), topic: b => { topic = b.dataset.v; draw(); }, all: () => { found.all = true; draw(); }, unfind: () => { found = null; draw(); },
    lookprof: b => { look.profiles = flip(look.profiles, b.dataset.v); b.setAttribute('aria-pressed', look.profiles.includes(b.dataset.v)); }, addone: () => { const url = look.input; H.shut(); say('Getting it…'); quiet(act('send_link', { url, people: [me().id] }, 'Added to your feed')); }, lookadd: () => { const { input, profiles } = look; H.shut(); follow(input, { profiles }); },
    more: b => { open = open === b.dataset.v ? null : b.dataset.v; draw(); }, pullone: b => quiet(act('pull', { id: b.dataset.v, background: true })), del: b => { const c = S.creators.find(x => x.id === b.dataset.v); quiet(act('creator_del', { id: c.id }, `Stopped following ${c.name}`)); },
    prof: b => { const c = b.dataset.id, on = me().profiles.filter(q => q.src.includes(c)).map(q => q.id); quiet(act('creator_set', { id: c, profiles: flip(on, b.dataset.v) }, 'Saved')); },
    unmute: b => quiet(act('person_set', { id: me().id, unmute: b.dataset.v }, 'You’ll see it again')), theme: b => { ZB.setTheme(b.dataset.v); draw(); },
    light: () => { const have = S.settings.block.split(',').map(s => s.trim()).filter(Boolean); quiet(act('settings', { block: [...new Set([...have, ...S.lightWords.split(',').map(s => s.trim())])].join(', ') }, 'Added')); },
    grown: b => askAge(b.dataset.then, look?.input),
    isgrown: async b => {
      const { then, v } = b.dataset; b.disabled = true;
      try { await act('settings', { nsfw: 'mark' }); await act('person_set', { id: me().id, prefs: { adult: true } }, 'Adult posts are on'); } catch { return H.shut(); }
      if (then === 'look' && v) return preview(v); H.shut(); if (then === 'find' && found) find(found.q);
    },
    backup: async () => parent.Phone.backup(JSON.stringify(await api('/api/backup'), null, 1)),
    topicpick: b => { const v = b.dataset.v; picked.has(v) ? picked.delete(v) : picked.add(v); draw(); },
    start: async () => {
      busy = true; const inputs = picks().map(x => x.input), tabs = profiles(); draw();
      try { const r = await api('/api/act/start', { inputs, ...(each && tabs.length > 1 && { profiles: tabs }) }); if (inputs.length && !r.added.length) say('None of those places answered. Check your internet, then look again from your feed.'); if (inputs.length) return parent.ZF.home(true); busy = false; await load(); say('Your feed is ready. Now find something to follow.'); }
      catch (e) { busy = false; await quiet(load()); say(e.message); }
    },
  };
  $('#back').addEventListener('click', () => document.referrer.includes('/f/') ? history.back() : parent.ZF.home(true));
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    // Buttons that can't be undone ask once more.
    if (b.dataset.sure && sure !== b) { sure = b; const was = b.innerHTML; b.textContent = b.dataset.sure; b.classList.add('sure'); setTimeout(() => { if (sure === b) sure = null; if (b.isConnected) { b.innerHTML = was; b.classList.remove('sure'); } }, 4000); return; }
    sure = null; H[b.dataset.a]?.(b, e);
  });
  // Every setting is kept as soon as it's changed.
  document.addEventListener('change', e => {
    const t = e.target, v = t.type === 'checkbox' ? t.checked : t.value, d = t.dataset, f = t.files?.[0];
    if (t.id === 'restore' && f) return f.text().then(text => quiet(act('restore', { backup: text }, r => `Restored ${plural(r.sources, 'source')}`).then(() => parent.ZF.home(true))));
    if (t.id === 'opml' && f) return f.text().then(text => quiet(act('opml', { text }, r => `Adding ${plural(r.added.length, 'feed')}${r.skipped.length ? `. Skipped ${r.skipped.length}` : ''}`)));
    if (t.id === 'each') { each = v; return; }
    if (t.id === 'wifi') return quiet(api('/api/phone', { wifi: v }).then(load));
    if (t.id === 'adult') { if (v) { t.checked = false; return askAge(); } return quiet(act('settings', { nsfw: 'drop' }).then(() => act('person_set', { id: me().id, prefs: { adult: false } }, 'Adult posts are off, and the ones here are hidden'))); }
    if (t.id === 'quiet') return quiet(act('person_set', { id: me().id, prefs: { quiet: v ? '22:00-07:00' : '' } }, v ? 'Quiet hours are on' : 'Always open'));
    if ('q' in d) { const both = [...document.querySelectorAll('[data-q]')].map(i => i.value); if (both.every(Boolean)) quiet(act('person_set', { id: me().id, prefs: { quiet: both.join('-') } }, 'Saved')); return; }
    if (d.rule) return quiet(act('settings', { [d.rule]: v }, 'Saved'));
    if (d.pref) return quiet(act('person_set', { id: me().id, prefs: { [d.pref]: v } }, 'Saved'));
    if (d.me) return quiet(act('person_set', { id: me().id, [d.me]: v }, 'Saved'));
    if (d.src) return quiet(act('creator_set', { id: d.id, [d.src]: d.src === 'trust' ? (v ? 'review' : 'paused') : v }, d.src === 'trust' ? (v ? 'It’s on again' : 'Paused. Nothing new comes in from it.') : 'Saved'));
  });
  document.addEventListener('input', e => {
    const t = e.target; if (t.id !== 'srcq') return; srcq = t.value; clearTimeout(t.t);
    t.t = setTimeout(() => { const at = t.selectionStart, on = document.activeElement === t; t.blur(); draw(); if (on) { const n = $('#srcq'); n?.focus(); n?.setSelectionRange(at, at); } }, 250);
  });
  document.addEventListener('submit', e => { e.preventDefault(); const q = new FormData(e.target).get('input')?.trim(); document.activeElement?.blur(); if (q) find(q); });
  addEventListener('focusout', () => setTimeout(draw, 150));
  ZB.news = () => quiet(load());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) quiet(load()); });

  const h = location.hash.slice(1); if (NAMES[h]) tab = h;
  load().then(() => {
    const add = new URLSearchParams(location.search).get('add'); if (!add) return;
    history.replaceState(null, '', '/manage#sources'); S.people.length ? preview(add, true) : say('Set up your feed first, then share it again.');
  }, e => { $('#main').innerHTML = `<div class="empty"><p>${esc(e.message)}</p></div>`; });
})();
