// What both pages do differently on the phone: they talk to the engine in the app instead of a web
// server, and use the phone for sharing, copying, saving pictures and keeping the screen on.
(() => {
  const app = parent.Phone, engine = parent.ZF, ic = ZB.ic, set = (o, k, value) => Object.defineProperty(o, k, { value, configurable: true });
  ZB.phone = true;
  ZB.api = (path, data) => engine.ask(path, data);
  ZB.copy = async text => { app.copy(text); return true; };
  const setTheme = ZB.setTheme; ZB.setTheme = v => { setTheme(v); engine.theme(); };
  set(navigator, 'vibrate', () => { app.tick(); return true; });
  set(navigator, 'wakeLock', { request: async () => { app.awake(true); const w = { released: false, async release() { w.released = true; app.awake(false); } }; return w; } });
  set(navigator, 'canShare', () => true);
  set(navigator, 'share', async ({ files, url, text }) => { app.share(files?.[0]?.name || '', [text, files ? '' : url].filter(Boolean).join('\n')); });
  // Downloads go to the gallery.
  document.addEventListener('click', async e => {
    const a = e.target.closest('a[download]'); if (!a) return; e.preventDefault(); e.stopPropagation();
    const path = new URL(a.href).pathname;
    if (path.startsWith('/img/')) return app.save(JSON.stringify([path.slice(5)]));
    if (path.endsWith('/saved.zip')) { const f = await ZB.api(path.replace(/\/saved\.zip$/, '')); app.save(JSON.stringify(f.items.filter(x => x.saved).flatMap(x => x.media.map(m => m.src.slice(5))))); }
  }, true);

  // A thin line under the tabs that says what's going on.
  const line = document.querySelector('#status');
  function show(s) {
    const bar = s.busy ? `<span class="spin"></span><span>${s.total ? `Looking for new ones, ${Math.min(s.done + 1, s.total)} of ${s.total}` : 'Looking for new ones'}</span>` : !s.online ? '<span>No internet. You can still see what’s here.</span>' : s.waiting ? '<span>On mobile data, so it’s not looking by itself.</span><button type="button" class="linkish" id="look">Look now</button>' : '';
    if (line.innerHTML !== bar) line.innerHTML = bar; line.hidden = !bar;
  }
  // The strips behind the clock and the gesture bar belong to the frame. They dim along with the page.
  const windows = [...document.querySelectorAll('dialog')], around = parent.document.body.classList;
  const dim = () => { const d = windows.find(d => d.open); around.toggle('read', !!d?.matches('.reader')); around.toggle('dim', !!d && !d.matches('.reader')); engine.paint(); };
  for (const d of windows) new MutationObserver(dim).observe(d, { attributeFilter: ['open'] });
  dim();
  ZB.busy = () => engine.status().busy;
  let asked = 0;                               // you asked for this check, so say how it went
  ZB.check = async () => { if (ZB.busy()) return; asked = Date.now(); try { await ZB.api('/api/act/pull', { background: true }); } catch (e) { asked = 0; ZB.say(e.message); } };
  line.addEventListener('click', e => { if (e.target.id === 'look') ZB.check(); });
  engine.on(window, m => {
    if (m.status) show(m.status);
    if (m.say || m.trouble) ZB.say(m.say || m.trouble);
    if (m.news) ZB.news?.();
    if (m.done && asked) { asked = 0; const r = m.done; ZB.say(r.error || (r.added ? `${ZB.plural(r.added, 'new one')}` : 'Nothing new right now')); }
  });
  show(engine.status());
  ZB.tools = `<a class="btn ghostlink tool" href="/manage#sources" aria-label="Sources and settings" title="Sources and settings">${ic('<path d="M4 6h10M4 12h10M4 18h7"/><path d="M18 9v6M15 12h6"/>')}</a>`;
})();
