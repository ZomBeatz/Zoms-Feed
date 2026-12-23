// Unlocks the manager.
document.querySelector('#pin').addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, b = f.querySelector('button'); b.disabled = true;
  try { await ZB.api('/api/unlock', { pin: f.pin.value.trim() }); location.reload(); }
  catch (er) { document.querySelector('#why').textContent = er.message; f.pin.value = ''; f.pin.focus(); b.disabled = false; }
});
