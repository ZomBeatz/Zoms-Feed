// The frame around the pages. It stays put while you go between your feed and the sources, so the
// engine keeps running and a check for new posts isn’t cut off.
(() => {
  const app = window.Phone, page = document.querySelector('#page'), worker = new Worker('/engine.js', { type: 'module' });
  const asks = new Map(), ears = new Set(); let n = 0, token = '', status = { busy: false, online: true };
  const ZF = window.ZF = {
    status: () => status,
    ask: (path, data) => new Promise((ok, no) => { asks.set(++n, { ok, no }); worker.postMessage({ id: n, path, data }); }),
    // Pages listen for news. A page that's gone is forgotten.
    on(win, fn) { const e = { win, fn }; ears.add(e); win.addEventListener('pagehide', () => ears.delete(e)); },
    async home(replace) { token = (await ZF.ask('/api/me')).token; const to = token ? '/f/' + token : '/manage'; replace ? page.contentWindow.location.replace(to) : page.contentWindow.location.href = to; },
    feedLink: () => token ? '/f/' + token : '/manage',
    // How much room the clock, the camera, the gesture bar and the keyboard take.
    insets(t, r, b, l) { const s = document.documentElement.style; s.setProperty('--t', t + 'px'); s.setProperty('--r', r + 'px'); s.setProperty('--b', b + 'px'); s.setProperty('--l', l + 'px'); },
    // A link shared from another app: have a look at it as a source.
    link(url) { page.contentWindow.location.href = '/manage?add=' + encodeURIComponent(url) + '#sources'; },
    theme() { ZB.setTheme(ZB.theme()); paint(); }, paint: () => paint(),
    tell: msg => each(msg),
  };
  const paint = () => app.theme(getComputedStyle(document.documentElement).colorScheme === 'light' && !document.body.classList.contains('read'));
  const each = msg => { for (const e of [...ears]) try { e.fn(msg); } catch (er) { console.error(er); } };
  worker.onmessage = ({ data: m }) => {
    if (m.id) { const a = asks.get(m.id); asks.delete(m.id); return 'error' in m ? a?.no(Object.assign(new Error(m.error), { status: m.status })) : a?.ok(m.value); }
    if (m.ready) return ZF.home(true).then(() => app.started());
    if (m.broken) return stuck('Zom’s Feed couldn’t start. ' + m.broken);
    if (m.status) status = m.status;
    each(m);
  };
  const stuck = why => { document.querySelector('#stuck').hidden = false; document.querySelector('#why').textContent = why; app.stuck(); };
  worker.onerror = e => { console.error('engine', e.message, e.filename, e.lineno); if (!token) stuck('Zom’s Feed couldn’t start on this phone.'); };
  // The app hands over a direct line for the engine to save things with.
  addEventListener('message', e => { if (e.data === 'line' && e.ports[0]) worker.postMessage({ app: true }, [e.ports[0]]); });
  matchMedia('(prefers-color-scheme:dark)').addEventListener('change', paint); paint();
  // The look depends on things older versions of Android System WebView don't have.
  if (!CSS.supports('color', 'color-mix(in srgb,red,blue)')) stuck('Update “Android System WebView” in the Play Store, then open Zom’s Feed again.'); else app.ready();
})();
