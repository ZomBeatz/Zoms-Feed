// Shared by the manager and the feed pages: theme, escaping, toasts, talking to the server.
(() => {
  const get = () => { try { return localStorage.getItem('zf-theme') || 'auto'; } catch { return 'auto'; } };
  const apply = () => { const v = get(); if (v === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', v); };
  apply();
  const ic = d => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const ZB = window.ZB = {
    theme: get,
    setTheme(v) { try { v === 'auto' ? localStorage.removeItem('zf-theme') : localStorage.setItem('zf-theme', v); } catch {} apply(); },
    $: (s, from = document) => from.querySelector(s),
    ic,
    esc: s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'),
    plural: (n, w, many = w + 's') => `${n.toLocaleString()} ${n === 1 ? w : many}`,
    ago(t) { if (!t) return 'not yet'; const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} hr ago` : m < 2880 ? 'yesterday' : `${Math.round(m / 1440)} days ago`; },
    dayName(s) {
      const [y, m, d] = s.split('-').map(Number), t = new Date(y, m - 1, d), yd = new Date(); yd.setDate(yd.getDate() - 1);
      return t.toDateString() === yd.toDateString() ? 'Yesterday' : t.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
    },
    async api(path, data, more = {}) {
      let r;
      try { r = await fetch(path, data === undefined ? more : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), ...more }); }
      catch { throw Object.assign(new Error('Can’t reach Zom’s Feed. Check that it’s still running on your computer.'), { offline: true }); }
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong.'), { status: r.status });
      return j;
    },
    // A short message at the bottom. Pass `undo` for an Undo button.
    say(text, undo) {
      clearTimeout(ZB._t); document.querySelector('.toast')?.remove();
      // An open window sits above everything else, so the message goes inside it.
      (document.querySelector('dialog[open]') || document.body).insertAdjacentHTML('beforeend', `<div class="toast" role="status"><span>${ZB.esc(text)}</span>${undo ? '<button type="button" class="undo">Undo</button>' : ''}</div>`);
      const t = document.querySelector('.toast');
      if (undo) t.querySelector('.undo').onclick = () => { t.remove(); undo(); };
      ZB._t = setTimeout(() => t.remove(), undo ? 8000 : 5000);
    },
    // Browsers only allow the modern way of copying on https and on this computer, so there's an older way too.
    async copy(text) {
      try { await navigator.clipboard.writeText(text); return true; } catch {}
      const t = document.createElement('textarea'); t.value = text; t.readOnly = true; t.className = 'offscreen';
      (document.querySelector('dialog[open]') || document.body).append(t); t.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch {} t.remove(); return ok;
    },
    // How the memes in a profile are lined up.
    ORDERS: [['', 'Same as the rest of the feed'], ['mix', 'Mixed, sources take turns'], ['newest', 'Newest first'], ['story', 'Oldest new one first'], ['top', 'Most liked first'], ['shuffle', 'Shuffle']],
    heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21C5 16 2 12.5 2 8.5A4.5 4.5 0 0 1 12 6a4.5 4.5 0 0 1 10 2.5C22 12.5 19 16 12 21z"/></svg>',
    nothing: '<svg viewBox="0 0 120 90" aria-hidden="true"><rect x="22" y="14" width="70" height="56" rx="8" fill="var(--zb-surface-3)" transform="rotate(-8 57 42)"/><rect x="28" y="22" width="70" height="56" rx="8" fill="var(--zb-surface-2)" stroke="var(--zb-border)"/><path d="M63 64c-9-6-13-10-13-14a5.5 5.5 0 0 1 13-2.5a5.5 5.5 0 0 1 13 2.5c0 4-4 8-13 14z" fill="var(--zb-muted)"/></svg>',
    playIcon: ic('<path d="M7 4l13 8-13 8z"/>'),
    // A small still version, for grids. Videos show their first moment and a play mark.
    // Jokes come as a thin strip of tiny words. Those are shown as big words instead.
    strip: i => i.kind !== 'video' && i.alt && i.w > i.h * 3 && i.h < 160,
    thumb: (i, alt) => ZB.strip(i) ? `<span class="thumb wordy"><span>${ZB.esc(i.alt)}</span></span>` : i.kind === 'video'
      ? `<span class="thumb"><video src="${ZB.esc(i.src)}#t=0.1" muted playsinline preload="metadata" aria-label="${ZB.esc(i.alt || alt)}" tabindex="-1"></video><span class="vid">${ZB.playIcon}</span></span>`
      : `<span class="thumb"><img src="${ZB.esc(i.src)}" alt="${ZB.esc(i.alt || alt)}" draggable="false" loading="lazy" decoding="async"></span>`,
    // Windows that slide up. The phone's back button closes them, like people expect.
    open(d, html) {
      if (html !== undefined) d.innerHTML = html;
      if (d.open) return;
      const other = document.querySelector('dialog[open]');
      if (other) { other.close(); other.innerHTML = ''; history.replaceState({ zf: d.id }, ''); } else history.pushState({ zf: d.id }, '');
      d.showModal();
      if (d.dataset.ready) return; d.dataset.ready = '1';
      d.addEventListener('cancel', e => { e.preventDefault(); ZB.close(d); });
      d.addEventListener('click', e => { if (e.target === d) ZB.close(d); });
    },
    close(d) { if (!d?.open) return; d.close(); d.innerHTML = ''; if (history.state?.zf === d.id) history.back(); },
  };
  addEventListener('popstate', () => { for (const d of document.querySelectorAll('dialog[open]')) if (history.state?.zf !== d.id) { d.close(); d.innerHTML = ''; } });
})();
