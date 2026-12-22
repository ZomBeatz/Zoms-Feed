// The manager: review new posts, set up people and sources, house rules and links.
(() => {
  const { $, esc, plural, api, say } = ZB;
  const ic = d => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const I = {
    warn: ic('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h0"/>'),
    x: ic('<path d="M18 6 6 18M6 6l12 12"/>'), check: ic('<path d="M20 6 9 17l-5-5"/>'),
    ext: ic('<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>'),
    refresh: ic('<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>'),
  };
  const ROUTES = ['review', 'feeds', 'sources', 'people', 'settings'];
  const NAMES = { review: 'Review', feeds: 'Feeds', sources: 'Sources', people: 'People', settings: 'Settings' };
  let S = null, tab = 'review', picked = null, sure = null, busy = false, lost = false, open = null, qrFor = null;
  const qrBox = (link, note) => {
    let code = ''; try { code = ZBQR.svg(link, { label: 'Code for ' + link }); } catch {}
    const local = /\/\/(localhost|127\.)/.test(link);
    return `<div class="qr">${code}<div><p>${note}</p>${local ? '<p class="err">This link only works on this computer. Start Zom’s Feed with <code>--lan</code> so phones on your Wi-Fi can open it.</p>' : '<p class="hint">The phone has to be on the same Wi-Fi as this computer.</p>'}</div></div>`;
  };
  const rf = { src: '', q: '' };   // review filter

  async function load() {
    let same = false;
    try {
      const next = await api('/api/state');
      const key = JSON.stringify({ ...next, lastPull: 0, progress: 0, lastResult: 0, pulling: 0 });
      same = key === load.key && !lost; load.key = key; S = next; lost = false;
    } catch (e) { lost = e.message; }
    if (watching && S && !S.pulling) { watching = false; report(); }
    if (same) drawTop(); else draw();
    clearTimeout(load.t); load.t = setTimeout(load, S?.pulling ? 1500 : 30000);
  }
  async function act(name, data = {}, msg, undo) {
    try { const r = await api('/api/act/' + name, data); load.key = null; await load(); if (msg) say(typeof msg === 'function' ? msg(r) : msg, undo); return r; }
    catch (e) { load.key = null; await load(); say(e.message); throw e; }
  }
  const quiet = p => p.catch(() => {});
  const nameOf = id => S.people.find(p => p.id === id)?.name || 'Someone';
  const route = () => { const h = location.hash.slice(1); tab = h === 'creators' ? 'sources' : ROUTES.includes(h) ? h : 'review'; };

  function drawTop() {
    $('#tabs').innerHTML = ROUTES.map(k => {
      const n = !S ? 0 : k === 'review' ? S.waiting : k === 'sources' ? S.asks.length : 0;
      return `<a href="#${k}" ${tab === k ? 'aria-current="page"' : ''}>${NAMES[k]}${n ? ` <span class="pill num">${n}</span>` : ''}</a>`;
    }).join('');
    const b = $('#check'), pr = S?.progress; b.disabled = !S || S.pulling || busy; b.lastChild.textContent = pr?.total ? `Checking ${Math.min(pr.done + 1, pr.total)} of ${pr.total}…` : S?.pulling || busy ? 'Checking…' : 'Check now';
    $('#when').textContent = !S ? '' : S.progress ? (S.progress.added ? `${plural(S.progress.added, 'new post')} so far` : S.progress.now.length ? `Reading ${S.progress.now.join(', ')}` : '') : 'Checked ' + ZB.ago(S.lastPull);
    $('#banner').innerHTML = lost ? `<div class="banner"><div><p>${I.warn} ${esc(lost)}</p></div></div>`
      : S?.demo ? '<div class="banner"><div><p><b>Live demo.</b> Try anything. It’s made-up data, nothing goes online, and it’s thrown away when the demo stops.</p></div></div>' : '';
  }
  function draw() {
    drawTop();
    if (!S) { if (!lost) $('#main').innerHTML = '<div class="empty"><p>Opening Zom’s Feed…</p></div>'; return; }
    if (document.activeElement?.matches('input:not([type=checkbox]):not([type=radio]),textarea,select') && $('#main').contains(document.activeElement)) return;
    const m = $('#main'), y = m.scrollTop;
    m.innerHTML = V[tab]();
    m.scrollTop = y;
    const card = m.querySelector('.memo:not(.under)'); if (card) drag(card);
  }
  const chips = (all, on, act, extra = '') => all.map(p => `<button type="button" class="chip" data-a="${act}" data-id="${esc(p.id)}" ${extra} aria-pressed="${on.includes(p.id)}">${esc(p.name)}</button>`).join('');
  const seg = (label, act, id, cur, opts) => `<div class="seg" role="group" aria-label="${esc(label)}">${opts.map(([v, l]) => `<button type="button" data-a="${act}" data-id="${esc(id)}" data-v="${v}" aria-pressed="${cur === v}">${l}</button>`).join('')}</div>`;
  const srcName = id => S.creators.find(c => c.id === id)?.name || 'Sent by you';
  const reviewList = () => S.pending.filter(x => (!rf.src || x.src === rf.src) && (!rf.q || (x.text + ' ' + x.who + ' ' + x.author).toLowerCase().includes(rf.q.toLowerCase())));

  const V = {
    review() {
      if (!S.waiting) return `<div class="empty">${ZB.nothing}<h2>Nothing to review</h2><p>${S.creators.length ? 'New posts that need your OK show up here after the next check.' : 'Follow a source and its posts show up here.'}</p><button class="go" type="button" data-a="${S.creators.length ? 'pull' : 'go'}" data-id="sources">${S.creators.length ? 'Check now' : 'Add a source'}</button></div>`;
      const shown = reviewList(), [it, next] = shown;
      const srcs = S.creators.filter(c => c.waiting);
      const bar = `<div class="revbar"><div class="chips"><button type="button" class="chip" data-a="rsrc" data-id="" aria-pressed="${!rf.src}">All <span class="num dim">${S.waiting}</span></button>${srcs.map(c => `<button type="button" class="chip" data-a="rsrc" data-id="${esc(c.id)}" aria-pressed="${rf.src === c.id}">${esc(c.name)} <span class="num dim">${c.waiting}</span></button>`).join('')}</div>
        <input type="search" id="rq" placeholder="Search waiting posts" value="${esc(rf.q)}" aria-label="Search waiting posts" autocomplete="off"></div>`;
      if (!it) return `<div class="rev">${bar}<div class="empty"><p>Nothing waiting matches that.</p><button type="button" data-a="rclear">Show everything</button></div></div>`;
      if (picked?.id !== it.id) picked = { id: it.id, who: [...it.wait] };
      const card = (x, cls) => `<article class="memo ${cls}" ${cls ? 'aria-hidden="true"' : ''}>${x.flag ? `<div class="flag">${I.warn}${esc(x.flag)}</div>` : ''}${ZB.pics(x.media, x.who)}<div class="txt"><h3>${esc(x.who)}${x.author && x.author !== x.who ? ` <span class="hint">· ${esc(x.author)}</span>` : ''}</h3>${x.text ? `<p>${esc(x.text)}</p>` : ''}<p class="hint">${x.media.length > 1 ? `${x.media.length} pictures, swipe inside to see them. ` : ''}${x.score ? `${plural(x.score, 'like')}. ` : ''}${x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">See the original</a>` : ''}</p></div><div class="stamp y">Approve</div><div class="stamp n">Skip</div></article>`;
      const waiting = S.people.filter(p => it.wait.includes(p.id));
      return `<div class="rev">${bar}<p class="hint num">${plural(shown.length, 'post')} ${rf.src || rf.q ? 'match' : 'waiting'}${S.waiting > S.pending.length ? ` (showing the oldest ${S.pending.length})` : ''}. Swipe right or press → to approve, left or ← to skip.</p><div class="stack">${next ? card(next, 'under') : ''}${card(it, '')}</div>
        <div class="forwho"><span class="hint">Approve for</span><div class="chips" role="group" aria-label="Approve for">${chips(waiting, picked.who, 'pick')}</div></div>
        <div class="duo"><button type="button" class="bad" data-a="no">${I.x}Skip</button><button type="button" class="go" data-a="yes">${I.check}Approve</button></div>
        ${shown.length > 1 ? `<div class="row bulk"><span class="hint">All ${shown.length} shown:</span><button type="button" class="ghost" data-a="allyes" data-sure="Approve all ${shown.length}?">Approve all for everyone waiting</button><button type="button" class="ghost bad" data-a="allno" data-sure="Skip all ${shown.length}?">Skip all</button></div>` : ''}</div>`;
    },
    feeds() {
      if (!S.people.length) return `<div class="empty">${ZB.nothing}<h2>No feeds yet</h2><p>Add the first person and they get their own feed.</p><button class="go" type="button" data-a="go" data-id="people">Add someone</button></div>`;
      return `<div class="pad"><h1>Feeds</h1>
        <section class="card"><h3>Send a picture or video</h3><div class="drop" id="drop"><p>Drop a file here, or</p><button type="button" class="go" data-a="choose">Choose a file</button><input type="file" id="up" accept="image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm" hidden><div class="row"><span class="hint">Send to</span><div class="chips">${chips(S.people, sendTo(), 'sendto')}</div></div></div><p class="hint">It goes straight into their feed, with no review.</p></section>
        ${S.people.map(p => `<section class="card"><div class="row"><div class="grow"><h2>${esc(p.name)}</h2><p class="hint num">${p.mode === 'open' ? `Everything${p.prefs.limit ? `, up to ${p.prefs.limit} a day` : ''}. ${plural(p.count, 'post')} in the feed` : `Curated. ${p.today} of ${p.pack} handed out today, ${p.ready} more ready`}${p.saved ? `, ${p.saved} saved` : ''}.${p.prefs.autoplay ? ` TV mode, ${p.prefs.autoplay} seconds each.` : ''}</p></div><a href="${esc(p.link)}" target="_blank" rel="noopener"><button type="button" tabindex="-1">${I.ext}Open ${p.name === 'You' ? 'your feed' : esc(p.name) + '’s feed'}</button></a></div>
        ${p.items.length ? `<div class="grid">${p.items.map(x => `<div class="tile">${ZB.one(x.media[0], x.who, '')}<div><span class="hint">${esc(x.who)}${x.saved ? '. Saved' : ''}</span><button type="button" class="ghost bad" data-a="takeback" data-id="${esc(x.id)}" data-p="${esc(p.id)}">Take it back</button></div></div>`).join('')}</div>` : `<p class="hint">${p.mode === 'open' ? 'Nothing in this feed right now.' : 'Today’s batch is handed out the first time they open their feed.'}</p>`}</section>`).join('')}</div>`;
    },
    sources() {
      const cs = [...S.creators].sort((a, b) => a.name.localeCompare(b.name));
      const have = new Set(S.creators.map(c => (c.handle || '').toLowerCase()));
      const sug = S.suggested.filter(x => !have.has(x.input.toLowerCase()) && !S.creators.some(c => c.handle?.toLowerCase().startsWith(x.input.toLowerCase().split('@')[0])));
      return `<div class="pad"><h1>Sources</h1>
        ${S.asks.length ? `<section class="card"><h3>Requests</h3>${S.asks.map(a => `<div class="row"><p class="grow"><b>${esc(a.name)}</b> asked for “${esc(a.what)}”</p><button type="button" data-a="useask" data-id="${esc(a.id)}">Look it up</button><button type="button" class="ghost" data-a="noask" data-id="${esc(a.id)}">Dismiss</button></div>`).join('')}</section>` : ''}
        <form class="card" data-f="creator"><h3>Follow something</h3><div class="row"><input class="grow" id="handle" name="input" placeholder="Paste a link, handle or name" aria-label="Link, handle or name" autocapitalize="none" autocomplete="off" spellcheck="false" required><button class="go">Add</button></div>
          <details><summary class="hint">What can I paste?</summary><ul class="examples">
            <li><b>Bluesky:</b> <code>name.bsky.social</code>, a profile link, or a custom feed link</li>
            <li><b>Lemmy:</b> <code>c/memes@lemmy.world</code> or a community link</li>
            <li><b>Mastodon and the fediverse:</b> <code>@name@mastodon.social</code> or a hashtag like <code>#catsofmastodon@mastodon.social</code></li>
            <li><b>Tumblr:</b> <code>name.tumblr.com</code></li>
            <li><b>Any website with a feed:</b> its address, like <code>https://xkcd.com</code></li>
            <li><b>A folder on this computer:</b> its path, like <code>~/Pictures/Memes</code></li>
            <li><b>A feed from your own bridge:</b> a link from RSSHub or RSS-Bridge, once the bridge is added in Settings</li></ul>
            <p class="hint">Moving from a feed reader? Export your feeds as an OPML file and <button type="button" class="linkish" data-a="opml">add them all at once…</button></p><input type="file" id="opml" accept=".opml,.xml,text/xml,text/x-opml" hidden>
            <p class="hint">Reddit, Instagram, TikTok, X, Facebook, Threads, iFunny, Imgur and 9GAG only show posts to people who sign in, so Zom’s Feed can’t read them by itself. A feed bridge you run (Settings, Feed bridges) or a folder that another tool saves pictures into can bring them in.</p></details>
          <p class="hint">Zom’s Feed only reads public posts. It never signs in and never follows anyone from your accounts.</p></form>
        ${sug.length ? `<section class="card"><h3>Quick add</h3><p class="hint">Places that work well. Look at them yourself first.</p><div class="sug">${sug.map(x => `<div class="sugi"><div class="grow"><b>${esc(x.name)}</b> <span class="hint">${esc(x.where)}</span>${x.kid ? ' <span class="status ok">Good for kids</span>' : ''}<p class="hint">${esc(x.note)}</p></div><button type="button" data-a="quickadd" data-v="${esc(x.input)}">Add</button></div>`).join('')}</div></section>` : ''}
        ${cs.length ? `<section class="card list">${cs.map(c => {
          const anyCur = c.people.some(id => S.people.find(p => p.id === id)?.mode === 'curated');
          const opts = anyCur ? [['review', 'Review first'], ['auto', 'Auto-approve'], ['paused', 'Paused']] : [['review', 'On'], ['paused', 'Paused']];
          const more = open === c.id;
          return `<section><div class="row"><div class="grow"><h3>${esc(c.name)}</h3><p class="hint">${esc(S.kinds[c.type] || c.type)}. ${esc(c.handle)}. Checked ${ZB.ago(c.pulled)}${c.added ? `, ${plural(c.added, 'post')} so far` : ''}${c.waiting ? `, ${c.waiting} waiting` : ''}.${c.shared ? ` In feeds: ${c.shared}.${c.hearts ? ` Saved ${plural(c.hearts, 'time')}.` : ''}${c.hides ? ` Hidden ${plural(c.hides, 'time')}.` : ''}` : ''}</p></div>${c.trust === 'paused' ? '<span class="status mute">Paused</span>' : c.error ? '<span class="status bad">Problem</span>' : '<span class="status ok">On</span>'}</div>
            ${c.error ? `<p class="err">${esc(c.error)}</p>` : ''}${c.aiError ? `<p class="err">${I.warn} AI check: ${esc(c.aiError)}</p>` : ''}${c.warn ? `<p class="err">${I.warn} ${esc(c.warn)}</p>` : ''}
            ${seg(`How posts from ${c.name} are handled`, 'trust', c.id, c.trust === 'auto' && !anyCur ? 'review' : c.trust, opts)}
            <div class="row"><span class="hint">Who gets them</span><div class="chips grow">${chips(S.people, c.people, 'cwho', `data-c="${esc(c.id)}"`)}</div></div>
            ${!c.people.length ? '<p class="hint">Pick who gets these posts.</p>' : c.trust === 'auto' && anyCur ? '<p class="hint">Posts with a warning still wait for you.</p>' : ''}
            ${more ? `<div class="two">
              ${c.type === 'lemmy' ? `<label>Which posts<select data-cs="sort" data-id="${esc(c.id)}">${[['hot', 'Hot right now'], ['top', 'Top today'], ['new', 'Newest']].map(([v, l]) => `<option value="${v}" ${c.sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
              ${c.type !== 'folder' && c.type !== 'rss' && c.type !== 'tumblr' ? `<label>Only posts with at least this many likes<input type="number" inputmode="numeric" min="0" value="${+c.minScore}" data-cs="minScore" data-id="${esc(c.id)}"><span class="hint">0 takes everything.</span></label>` : ''}
              <label>Most new posts per check<input type="number" inputmode="numeric" min="0" max="50" value="${+c.perCheck}" data-cs="perCheck" data-id="${esc(c.id)}"><span class="hint">0 uses the house rule (${S.settings.perCheck}).</span></label>
              <label>Name<input value="${esc(c.name)}" maxlength="80" data-cs="name" data-id="${esc(c.id)}"></label></div>` : ''}
            <div class="row"><button type="button" class="ghost" data-a="more" data-id="${esc(c.id)}" aria-expanded="${more}">${more ? 'Fewer options' : 'More options'}</button><button type="button" class="ghost" data-a="pullone" data-id="${esc(c.id)}">${I.refresh}Check this one</button>${c.url ? `<a class="btn ghostlink" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${I.ext}Visit</a>` : ''}<span class="grow"></span><button type="button" class="ghost bad" data-a="delcreator" data-id="${esc(c.id)}" data-sure="Remove ${esc(c.name)}?">Remove</button></div></section>`;
        }).join('')}</section>` : '<p class="hint">You’re not following anything yet.</p>'}</div>`;
    },
    people() {
      const modes = { open: ['Everything', 'All posts from their sources, no approval.'], curated: ['Curated', 'You approve posts first. They get one batch a day.'] };
      const presetCards = (act, id = '') => `<div class="presets">${Object.entries(S.presets).map(([k, p]) => `<button type="button" class="preset" data-a="${act}" data-id="${esc(id)}" data-v="${k}"><b>${esc(p.label)}</b><span class="hint">${esc(p.note)}</span></button>`).join('')}</div>`;
      const tog = (p, k, label, note = '') => `<label class="opt"><input type="checkbox" data-pp="${k}" data-id="${esc(p.id)}" ${p.prefs[k] ? 'checked' : ''}><span><b>${label}</b>${note ? `<span class="hint">${note}</span>` : ''}</span></label>`;
      return `<div class="pad"><h1>People</h1>${S.people.map(p => {
        const more = open === p.id;
        return `<section class="card"><div class="row"><h2 class="grow">${esc(p.name)}</h2><a href="${esc(p.link)}" target="_blank" rel="noopener">Open their feed</a></div>
        ${seg(`Mode for ${p.name}`, 'mode', p.id, p.mode, Object.entries(modes).map(([v, [l]]) => [v, l]))}<p class="hint">${modes[p.mode][1]}</p>
        <div class="two">${p.mode === 'open' ? `<label>Most per day<input type="number" inputmode="numeric" min="0" max="500" value="${+p.prefs.limit}" data-pp="limit" data-id="${esc(p.id)}"><span class="hint">0 for no limit.</span></label>` : `<label>Pictures per day<input type="number" inputmode="numeric" min="1" max="200" value="${+p.pack}" data-c="pack" data-id="${esc(p.id)}"></label>`}
          <label>Days kept<input type="number" inputmode="numeric" min="1" max="60" value="${+p.keep}" data-c="keep" data-id="${esc(p.id)}"><span class="hint">Saved ones stay until they unsave them.</span></label></div>
        ${more ? `<div class="list prefs">
          <section><h4>Playing</h4><div class="two"><label>Order<select data-pp="order" data-id="${esc(p.id)}">${[['story', 'Oldest new one first'], ['newest', 'Newest first'], ['top', 'Most liked first'], ['shuffle', 'Shuffle']].map(([v, l]) => `<option value="${v}" ${p.prefs.order === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
            <label>TV mode: seconds per meme<input type="number" inputmode="numeric" min="0" max="120" value="${+p.prefs.autoplay}" data-pp="autoplay" data-id="${esc(p.id)}"><span class="hint">0 to swipe yourself. Videos play to the end.</span></label>
            <label>Quiet hours<input value="${esc(p.prefs.quiet)}" placeholder="21:00-07:00" data-pp="quiet" data-id="${esc(p.id)}"><span class="hint">The feed is closed then. Leave empty for always open.</span></label></div>
            ${tog(p, 'videos', 'Show videos')}${tog(p, 'sound', 'Start videos with sound', 'Otherwise they start muted.')}</section>
          <section><h4>What they see</h4>${tog(p, 'captions', 'Show captions')}${tog(p, 'source', 'Show where it’s from')}${tog(p, 'links', 'Links to the original and downloads', 'Lets them leave Zom’s Feed. Best off for kids.')}${S.settings.nsfw === 'mark' ? tog(p, 'adult', 'Show posts marked sensitive', 'Behind a blur, tap to show.') : ''}</section>
          <section><h4>What they can do</h4>${tog(p, 'save', 'Save favorites')}${tog(p, 'filters', 'Use the live filter', 'Search, pick sources, pictures or videos, change the order.')}${tog(p, 'hide', 'Hide memes and sources they don’t like')}${tog(p, 'ask', 'Ask for new sources')}</section>
          ${p.muted.length ? `<section><h4>Sources ${esc(p.name)} hid</h4>${p.muted.map(m => `<div class="row"><span class="grow">${esc(m.name)}</span><button type="button" class="ghost" data-a="unmute" data-id="${esc(p.id)}" data-v="${esc(m.id)}">Show again</button></div>`).join('')}</section>` : ''}
          <section><h4>Start over with a setup</h4>${presetCards('applypreset', p.id)}</section>
          <section><h4>Name</h4><input value="${esc(p.name)}" maxlength="30" data-c="name" data-id="${esc(p.id)}" aria-label="Name"></section></div>` : ''}
        <label>Their feed link<span class="linkrow"><input readonly value="${esc(p.link)}" aria-label="Feed link for ${esc(p.name)}"><button type="button" data-a="copy" data-v="${esc(p.link)}">Copy</button></span><span class="hint">Anyone with this link sees ${p.name === 'You' ? 'your' : esc(p.name) + '’s'} feed and nothing else. Open it on their device and add it to the home screen.</span></label>
        ${qrFor === p.id ? qrBox(p.link, `Point ${p.name === 'You' ? 'your' : esc(p.name) + '’s'} phone camera here to open the feed.`) : ''}
        <div class="row"><button type="button" class="ghost" data-a="more" data-id="${esc(p.id)}" aria-expanded="${more}">${more ? 'Fewer settings' : 'All settings'}</button><button type="button" class="ghost" data-a="qr" data-id="${esc(p.id)}" aria-expanded="${qrFor === p.id}">${qrFor === p.id ? 'Hide code' : 'Show a code for phones'}</button><button type="button" class="ghost" data-a="relink" data-id="${esc(p.id)}" data-sure="Old link stops working. Sure?">Make a new link</button><span class="grow"></span><button type="button" class="ghost bad" data-a="delperson" data-id="${esc(p.id)}" data-sure="Remove ${esc(p.name)} and their feed?">Remove</button></div></section>`;
      }).join('')}
        <form class="card" data-f="person"><h3>${S.people.length ? 'Add someone' : 'Whose feed is first?'}</h3><input name="name" maxlength="30" placeholder="Name, nickname, or a screen like “Living room TV”" aria-label="Name" required>
        <p class="hint">Pick a setup. You can change everything after.</p>
        <div class="presets">${Object.entries(S.presets).map(([k, p], n) => `<label class="preset"><input type="radio" name="preset" value="${k}" ${n === 0 ? 'checked' : ''}><b>${esc(p.label)}</b><span class="hint">${esc(p.note)}</span></label>`).join('')}</div><div><button class="go">Add</button></div></form></div>`;
    },
    settings() {
      const R = S.settings, theme = ZB.theme(), mb = n => n < 1e6 ? `${Math.round(n / 1e3)} KB` : `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;
      return `<div class="pad"><h1>Settings</h1>
        <form class="card" data-f="rules"><h3>House rules</h3><p class="hint">These apply to new posts as they come in.</p>
          <label class="opt"><input type="checkbox" name="ads" ${R.ads ? 'checked' : ''}><span><b>Skip sponsored posts</b><span class="hint num">${plural(R.adsSkipped, 'post')} skipped so far. Catches #ad, discount codes and “link in bio”.</span></span></label>
          <fieldset><legend><b>Posts a site marks as adult or sensitive</b></legend>
            ${[['drop', 'Never let them in', 'Safest. Best with kids in the house.'], ['hold', 'Hold them for me to review', 'Even for Everything feeds.'], ['mark', 'Let them in for people I choose', 'Shown behind a blur, only to people with “Show posts marked sensitive” on.']].map(([v, l, d]) => `<label class="opt"><input type="radio" name="nsfw" value="${v}" ${R.nsfw === v ? 'checked' : ''}><span><b>${l}</b><span class="hint">${d}</span></span></label>`).join('')}</fieldset>
          <label>Never let in posts with these words<textarea name="block" rows="2" placeholder="Separate words with commas">${esc(R.block)}</textarea><span class="hint num">${plural(R.blockedCount, 'post')} blocked so far. Checks the text and picture descriptions, not words inside a picture.</span></label>
          <div class="row"><button type="button" class="ghost" data-a="light">Add a “keep it light” list</button><span class="hint">Politics, news, violence and adult words.</span></div>
          <label>For curated feeds, hold posts with these words<textarea name="words" rows="2" placeholder="Separate words with commas">${esc(R.words)}</textarea></label>
          <div class="two">
            <label>Check for new posts every (hours)<input type="number" inputmode="numeric" name="hours" min="1" max="168" value="${+R.hours}"></label>
            <label>Most new posts per source, per check<input type="number" inputmode="numeric" name="perCheck" min="1" max="50" value="${+R.perCheck}"><span class="hint">Stops one busy source taking over.</span></label>
            <label>Skip posts older than (days)<input type="number" inputmode="numeric" name="maxAge" min="1" max="60" value="${+R.maxAge}"></label>
            <label>Storage limit (MB)<input type="number" inputmode="numeric" name="cap" min="50" value="${+R.cap}"><span class="hint num">Using ${mb(S.used)}. Oldest unsaved posts go first.</span></label></div>
          <label class="opt"><input type="checkbox" name="dedupe" ${R.dedupe ? 'checked' : ''}><span><b>Skip repeats</b><span class="hint">The same picture posted in more than one place only shows once.</span></span></label>
          <label class="opt"><input type="checkbox" name="video" ${R.video ? 'checked' : ''}><span><b>Download videos</b><span class="hint">Videos use more space than pictures.</span></span></label>
          <label>Largest video (MB)<input type="number" inputmode="numeric" name="videoMax" min="1" max="200" value="${+R.videoMax}"></label>
          <div><button class="go">Save rules</button></div></form>
        <form class="card" data-f="bridges"><h3>Feed bridges</h3>
          <p>Instagram, X, Facebook, iFunny, Reddit and similar sites only show posts to people who sign in, so Zom’s Feed can’t read them by itself. If you run a feed bridge on your own server, like <b>RSSHub</b> or <b>RSS-Bridge</b>, it can turn those accounts into feeds. Add the bridge’s address here, then paste the feed links it makes on the Sources tab.</p>
          <label>Bridge addresses<textarea name="bridges" rows="2" placeholder="http://192.168.1.20:1200" autocapitalize="none" spellcheck="false">${esc((R.bridges || []).join('\n'))}</textarea><span class="hint">One per line. These are the only places on your own network Zom’s Feed will read from. Any sign-in a site needs is set up in the bridge, not here.</span></label>
          <div><button class="go">Save bridges</button></div></form>
        <form class="card" data-f="ai"><h3>AI check for kids’ feeds</h3>
          <p>Your own AI server can look at each new picture before it reaches a curated feed. Anything it isn’t sure about waits for you on the Review tab with its reason. It runs on your server with <b>Ollama</b> and a model that can see pictures, so nothing is sent anywhere else.</p>
          <label class="opt"><input type="checkbox" name="on" ${R.ai?.on ? 'checked' : ''}><span><b>Check new pictures with AI</b><span class="hint num">${plural(R.aiChecked || 0, 'picture')} checked so far, ${R.aiHeld || 0} held for you.</span></span></label>
          <div class="two"><label>AI server address<input name="url" value="${esc(R.ai?.url || '')}" placeholder="http://192.168.1.20:11434" autocapitalize="none" spellcheck="false"></label>
            <label>Model<input name="model" value="${esc(R.ai?.model || 'llava')}" placeholder="llava" autocapitalize="none" spellcheck="false"><span class="hint">Any Ollama model that can see pictures, like llava, llama3.2-vision, gemma3 or moondream.</span></label></div>
          <fieldset><legend><b>Who it watches over</b></legend>${[['curated', 'Curated feeds', 'Pictures headed to curated feeds wait for you if the AI isn’t sure.'], ['all', 'Everyone', 'Even Everything feeds wait for you on those pictures.']].map(([v, l, d]) => `<label class="opt"><input type="radio" name="who" value="${v}" ${(R.ai?.who || 'curated') === v ? 'checked' : ''}><span><b>${l}</b><span class="hint">${d}</span></span></label>`).join('')}</fieldset>
          <label class="opt"><input type="checkbox" name="hold" ${(R.ai?.unchecked || 'hold') === 'hold' ? 'checked' : ''}><span><b>Hold what the AI can’t check</b><span class="hint">Videos, GIFs, and pictures it couldn’t answer about wait for you too.</span></span></label>
          <p class="hint">The AI can be wrong. It only holds posts back for you to look at, it never lets anything in by itself.</p>
          <div class="row"><button class="go">Save AI check</button><button type="button" class="ghost" data-a="aitest">Test the connection</button></div></form>
        <section class="card"><h3>Theme</h3>${seg('Theme', 'theme', '', theme, [['auto', 'Match my computer'], ['light', 'Light'], ['dark', 'Dark']])}</section>
        <section class="card"><h3>Other devices</h3>
          ${S.lan ? `<p>Phones and tablets on your Wi-Fi can open feed links. To manage from another device, open this link there once:</p><span class="linkrow"><input readonly value="${esc(S.managerLink)}" aria-label="Manager link"><button type="button" data-a="copy" data-v="${esc(S.managerLink)}">Copy</button></span><p class="hint">Keep the manager link to yourself. Anyone with it can change everything.</p>${qrFor === 'mgr' ? qrBox(S.managerLink, 'Point your phone camera here to manage from it.') : ''}<div><button type="button" class="ghost" data-a="qr" data-id="mgr">${qrFor === 'mgr' ? 'Hide code' : 'Show a code for your phone'}</button></div>`
            : `<p>Right now only this computer can open Zom’s Feed. To use feed links on phones, tablets and TVs on your Wi-Fi, start it with <code>--lan</code>:</p><pre>npm start -- --lan</pre>`}</section>
        <section class="card"><h3>Backup</h3><p>Save your people, their feed links, your sources and these rules as one file. Pictures aren’t included.</p>
          <div class="row"><a class="btn" href="/api/backup" download>Download a backup</a><button type="button" class="ghost" data-a="restore">Restore from a backup…</button><input type="file" id="restore" accept="application/json,.json" hidden></div>
          <p class="hint">Keep backups private: they hold everyone’s feed links. Restoring replaces your people, sources and rules with the ones in the file.</p></section>
        <section class="card"><h3>How posts come in</h3><p>Zom’s Feed reads public posts from Bluesky, Lemmy, Mastodon, Tumblr and website feeds. It has no accounts, no passwords and no tokens, so it can’t post, like or follow anything, and it can’t touch your accounts. It won’t open addresses on your own network.</p>
          <p class="hint">${S.demo ? 'This is the demo, so nothing goes online.' : `Everything is saved on this computer, in ${esc(S.dataDir)}.`} Version ${esc(S.version || '')}.</p></section></div>`;
    },
  };

  const aiForm = f => { const d = Object.fromEntries(new FormData(f)); return { on: !!d.on, url: d.url, model: d.model, who: d.who, unchecked: d.hold ? 'hold' : 'allow' }; };

  // ---- review swiping ----
  function drag(card) {
    let x0 = null, dx = 0;
    const [y, n] = card.querySelectorAll('.stamp'), many = card.querySelectorAll('.pics > *').length > 1;
    card.onpointerdown = e => { if ((many && e.target.closest('.pics')) || e.target.closest('a,video')) return; x0 = e.clientX; card.setPointerCapture(e.pointerId); card.classList.remove('back'); };
    card.onpointermove = e => { if (x0 === null) return; dx = e.clientX - x0; card.style.transform = `translateX(${dx}px) rotate(${dx / 24}deg)`; y.style.opacity = Math.min(1, Math.max(0, dx / 90)); n.style.opacity = Math.min(1, Math.max(0, -dx / 90)); };
    card.onpointerup = card.onpointercancel = e => {
      if (x0 === null) return; const d = dx; x0 = null; dx = 0;
      if (e.type === 'pointerup' && Math.abs(d) > 90) return decide(d > 0);
      card.classList.add('back'); card.style.transform = ''; y.style.opacity = n.style.opacity = 0;
    };
  }
  async function decide(ok) {
    const it = reviewList()[0], card = $('.memo:not(.under)'); if (!it || busy) return;
    if (ok && !picked.who.length) { if (card) { card.className = 'memo back'; card.style.transform = ''; } return say('Pick at least one person first.'); }
    busy = true;
    if (card) { card.classList.add('fly'); card.style.transform = `translateX(${ok ? 120 : -120}%) rotate(${ok ? 12 : -12}deg)`; card.style.opacity = 0; }
    await new Promise(r => setTimeout(r, matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 180));
    await quiet(act('review', { id: it.id, ok, people: picked.who }, r => ok ? `Approved for ${r.names.join(' and ')}` : 'Skipped', () => quiet(act('undo', { id: it.id }, 'Undone'))));
    busy = false; drawTop();
  }
  async function decideAll(ok) {
    const shown = reviewList(); if (!shown.length) return;
    const everyone = S.people.map(p => p.id);
    const r = await quiet(act('review_many', { ids: shown.map(x => x.id), ok, people: everyone }, r => `${ok ? 'Approved' : 'Skipped'} ${plural(r.count, 'post')}`, () => quiet(act('undo', { id: r?.ids || shown.map(x => x.id) }, 'Undone'))));
  }

  // ---- sending your own picture ----
  let sendSel = null;
  const sendTo = () => sendSel ??= S.people.map(p => p.id);
  async function upload(f) {
    if (!f) return;
    if (!/^(image\/(jpeg|png|gif|webp)|video\/(mp4|webm))$/.test(f.type)) return say('That file isn’t a picture or video Zom’s Feed can show (JPEG, PNG, GIF, WebP, MP4 or WebM).');
    if (f.size > 60e6) return say('That file is too big. The limit is 60 MB.');
    const data = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(f); });
    quiet(act('upload', { data, people: sendTo() }, `Sent to ${sendTo().map(nameOf).join(' and ')}`));
  }
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'up') return upload(t.files[0]);
    if (t.id === 'opml' && t.files[0]) return t.files[0].text().then(text => quiet(act('opml', { text }, r => { watching = true; return `Adding ${plural(r.added.length, 'feed')}${r.skipped.length ? `. Skipped ${r.skipped.length}: ${r.skipped.slice(0, 3).join('; ')}` : ''}`; })));
    if (t.id === 'restore' && t.files[0]) return t.files[0].text().then(text => quiet(act('restore', { backup: text }, r => `Restored ${plural(r.people, 'person')} and ${plural(r.sources, 'source')}`)));
    if (t.dataset.c) return quiet(act('person_set', { id: t.dataset.id, [t.dataset.c]: t.value }, 'Saved'));
    if (t.dataset.pp) return quiet(act('person_set', { id: t.dataset.id, prefs: { [t.dataset.pp]: t.type === 'checkbox' ? t.checked : t.value } }, 'Saved'));
    if (t.dataset.cs) return quiet(act('creator_set', { id: t.dataset.id, [t.dataset.cs]: t.value }, 'Saved'));
  });
  document.addEventListener('input', e => { if (e.target.id === 'rq') { rf.q = e.target.value; clearTimeout(rf.t); rf.t = setTimeout(() => { const pos = e.target.selectionStart; e.target.blur(); draw(); const q = $('#rq'); q?.focus(); q?.setSelectionRange(pos, pos); }, 250); } });
  document.addEventListener('dragover', e => { const d = e.target.closest?.('#drop'); if (d) { e.preventDefault(); d.classList.add('over'); } });
  document.addEventListener('dragleave', e => e.target.closest?.('#drop')?.classList.remove('over'));
  document.addEventListener('drop', e => { const d = e.target.closest?.('#drop'); if (!d) return; e.preventDefault(); d.classList.remove('over'); upload(e.dataTransfer.files[0]); });

  // ---- buttons ----
  const flip = (a, v) => a.includes(v) ? a.filter(x => x !== v) : [...a, v];
  async function follow(input) {
    busy = true; drawTop(); say('Looking it up…');
    const r = await quiet(act('creator_add', { input, background: true }, r => `Following ${r.name}. Getting its posts…`));
    if (r) { watching = true; load(); }
    busy = false; drawTop();
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const a = b.dataset.a, id = b.dataset.id;
    if (b.dataset.sure && sure !== b) { sure = b; b.dataset.was = b.innerHTML; b.textContent = b.dataset.sure; b.classList.add('sure'); setTimeout(() => { if (sure === b) { sure = null; b.innerHTML = b.dataset.was; b.classList.remove('sure'); } }, 4000); return; }
    sure = null;
    const H = {
      go() { location.hash = id; },
      pull() { pull(); },
      choose() { $('#up').click(); },
      yes() { decide(true); }, no() { decide(false); }, allyes() { decideAll(true); }, allno() { decideAll(false); },
      rsrc() { rf.src = id; picked = null; draw(); }, rclear() { rf.src = ''; rf.q = ''; draw(); },
      pick() { picked.who = flip(picked.who, id); b.setAttribute('aria-pressed', picked.who.includes(id)); },
      sendto() { sendSel = flip(sendTo(), id); b.setAttribute('aria-pressed', sendSel.includes(id)); },
      takeback() { const p = b.dataset.p; quiet(act('takeback', { id, person: p }, `Taken out of ${nameOf(p)}’s feed`, () => quiet(act('undo', { id }, 'Undone')))); },
      trust() { quiet(act('creator_set', { id, trust: b.dataset.v }, b.dataset.v === 'paused' ? 'Paused. Nothing new comes in from it.' : 'Saved')); },
      cwho() { const c = S.creators.find(x => x.id === b.dataset.c); quiet(act('creator_set', { id: c.id, people: flip(c.people, id) })); },
      delcreator() { const c = S.creators.find(x => x.id === id); quiet(act('creator_del', { id }, `Stopped following ${c.name}`)); },
      pullone() { pull(id); },
      quickadd() { follow(b.dataset.v); },
      more() { open = open === id ? null : id; draw(); },
      qr() { qrFor = qrFor === id ? null : id; draw(); },
      restore() { $('#restore').click(); },
      opml() { $('#opml').click(); },
      useask() { const i = $('#handle'); i.value = S.asks.find(a => a.id === id).what; i.focus(); },
      noask() { quiet(act('ask_del', { id })); },
      mode() { const p = S.people.find(x => x.id === id), v = b.dataset.v; if (p.mode !== v) quiet(act('person_set', { id, mode: v }, v === 'open' ? `${p.name} now gets everything` : `${p.name}’s new posts now wait for your OK`)); },
      applypreset() { const p = S.people.find(x => x.id === id); quiet(act('person_set', { id, preset: b.dataset.v }, `${p.name} is set up as ${S.presets[b.dataset.v].label}`)); },
      unmute() { quiet(act('person_set', { id, unmute: b.dataset.v }, 'They’ll see it again')); },
      relink() { quiet(act('person_set', { id, relink: true }, 'New link made. The old one no longer works.')); },
      delperson() { const p = S.people.find(x => x.id === id); quiet(act('person_del', { id }, `Removed ${p.name}`)); },
      light() { const t = document.querySelector('textarea[name=block]'); const have = t.value.split(',').map(s => s.trim()).filter(Boolean); t.value = [...new Set([...have, ...S.lightWords.split(',').map(s => s.trim())])].join(', '); say('Added. Press Save rules to keep them.'); },
      theme() { ZB.setTheme(b.dataset.v); draw(); },
      aitest() { const f = b.closest('form'); say('Asking your AI server…'); api('/api/act/ai_test', aiForm(f)).then(r => say(r.message), e => say(e.message)); },
      copy() { navigator.clipboard?.writeText(b.dataset.v).then(() => say('Copied'), () => say('Couldn’t copy. Select the text and copy it instead.')); },
    };
    H[a]?.();
  });
  document.addEventListener('submit', async e => {
    const f = e.target; if (!f.dataset.f) return; e.preventDefault();
    const d = Object.fromEntries(new FormData(f));
    document.activeElement?.blur();
    if (f.dataset.f === 'person') quiet(act('person_add', { name: d.name, preset: d.preset }, r => `${r.name} has a feed. Send them their link from here.`));
    if (f.dataset.f === 'rules') quiet(act('settings', { ads: !!d.ads, dedupe: !!d.dedupe, video: !!d.video, nsfw: d.nsfw, words: d.words, block: d.block, hours: d.hours, cap: d.cap, perCheck: d.perCheck, maxAge: d.maxAge, videoMax: d.videoMax }, 'Rules saved'));
    if (f.dataset.f === 'creator') { await follow(d.input); }
    if (f.dataset.f === 'bridges') quiet(act('settings', { bridges: d.bridges }, 'Bridges saved'));
    if (f.dataset.f === 'ai') quiet(act('settings', { ai: aiForm(f) }, d.on ? 'AI check is on' : 'AI check saved'));
  });
  document.addEventListener('keydown', e => {
    if (tab !== 'review' || e.target.closest?.('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowRight') decide(true); if (e.key === 'ArrowLeft') decide(false);
  });
  // Checking runs on the computer in the background. The page follows along and says how it went.
  let watching = false;
  async function pull(id) {
    try { await api('/api/act/pull', { background: true, ...(typeof id === 'string' && { id }) }); }
    catch (e) { return say(e.message); }
    watching = true; await load();
  }
  function report() {
    const r = S.lastResult; if (!r) return;
    say(r.error ? r.error : r.name && !r.added ? (r.problems ? `${r.name} had a problem, see Sources.` : `No new posts with pictures from ${r.name} yet.`) : r.added ? `${plural(r.added, 'new post')} came in${r.problems ? `. ${plural(r.problems, 'source')} had a problem, see Sources.` : ''}` : r.problems ? `Nothing new. ${plural(r.problems, 'source')} had a problem, see Sources.` : 'Nothing new right now');
  }
  $('#check').addEventListener('click', () => pull());
  addEventListener('hashchange', () => { route(); picked = null; open = null; draw(); $('#main').scrollTop = 0; });
  addEventListener('focusout', () => setTimeout(() => { if (!document.activeElement?.matches('input,textarea,select')) draw(); }, 0));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  setInterval(drawTop, 60000);
  route(); load();
})();
