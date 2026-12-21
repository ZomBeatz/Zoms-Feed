// Shared by the manager and the feed pages: theme, escaping, toasts, talking to the server.
(() => {
  const get = () => { try { return localStorage.getItem('zf-theme') || 'auto'; } catch { return 'auto'; } };
  const apply = () => { const v = get(); if (v === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', v); };
  apply();
  const ZB = window.ZB = {
    theme: get,
    setTheme(v) { try { v === 'auto' ? localStorage.removeItem('zf-theme') : localStorage.setItem('zf-theme', v); } catch {} apply(); },
    $: s => document.querySelector(s),
    esc: s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'),
    plural: (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`,
    ago(t) { if (!t) return 'not yet'; const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} hr ago` : `${Math.round(m / 1440)} days ago`; },
    today() { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; },
    dayName(s) {
      const [y, m, d] = s.split('-').map(Number), t = new Date(y, m - 1, d), yd = new Date(); yd.setDate(yd.getDate() - 1);
      return t.toDateString() === yd.toDateString() ? 'Yesterday' : t.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
    },
    async api(path, data) {
      let r;
      try { r = await fetch(path, data === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }); }
      catch { throw new Error('Can’t reach Zom’s Feed. Check that it’s still running on your computer.'); }
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong.'), { status: r.status });
      return j;
    },
    say(text, undo) {
      clearTimeout(ZB._t); document.querySelector('.toast')?.remove();
      document.body.insertAdjacentHTML('beforeend', `<div class="toast" role="status"><span>${ZB.esc(text)}</span>${undo ? '<button type="button" class="undo">Undo</button>' : ''}</div>`);
      if (undo) document.querySelector('.toast .undo').onclick = () => { document.querySelector('.toast')?.remove(); undo(); };
      ZB._t = setTimeout(() => document.querySelector('.toast')?.remove(), 6000);
    },
    heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21C5 16 2 12.5 2 8.5A4.5 4.5 0 0 1 12 6a4.5 4.5 0 0 1 10 2.5C22 12.5 19 16 12 21z"/></svg>',
    nothing: '<svg viewBox="0 0 120 90" aria-hidden="true"><rect x="22" y="14" width="70" height="56" rx="8" fill="var(--zb-surface-3)" transform="rotate(-8 57 42)"/><rect x="28" y="22" width="70" height="56" rx="8" fill="var(--zb-surface-2)" stroke="var(--zb-border)"/><path d="M63 64c-9-6-13-10-13-14a5.5 5.5 0 0 1 13-2.5a5.5 5.5 0 0 1 13 2.5c0 4-4 8-13 14z" fill="var(--zb-muted)"/></svg>',
    one: (i, who, video = 'controls') => i.kind === 'video'
      ? `<video src="${ZB.esc(i.src)}" muted loop playsinline preload="metadata" ${video} aria-label="${ZB.esc(i.alt || 'Video from ' + who)}"></video>`
      : `<img src="${ZB.esc(i.src)}" alt="${ZB.esc(i.alt || 'Picture from ' + who)}" ${i.w ? `width="${+i.w}" height="${+i.h}"` : ''} draggable="false" loading="lazy">`,
    pics: (imgs, who) => `<div class="pics">${imgs.map(i => ZB.one(i, who, 'autoplay')).join('')}</div>`,
  };
})();
