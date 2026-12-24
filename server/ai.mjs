// An optional second pair of eyes for curated feeds: your own AI server looks at each new picture
// before anyone sees it. It works with Ollama (https://ollama.com) running a model that can see
// pictures, like llava, llama3.2-vision, gemma3 or moondream. Nothing is sent anywhere else.
// The AI can be wrong in both directions, so it only ever holds posts back for you to look at.
import * as net from './net.mjs';

export const PROMPT = `You check pictures for a family meme feed that children may see.
Look at the picture, including any words in it.
Mark it unsafe if it shows or describes any of: nudity or sexual content, graphic violence, blood or gore,
self-harm, drugs, weapons used against people, hateful symbols or slurs, or cruel bullying.
Ordinary jokes, cartoons, animals and mild rude humor are safe.
Answer only with JSON like {"safe": true, "reason": "a few words"}.`;

// What the AI can look at: still pictures. Videos and moving GIFs are left to you.
const LOOKS = new Set(['jpg', 'png', 'webp']);
export const canCheck = ext => LOOKS.has(ext);

export function verdict(text) {
  const s = String(text || '').trim();
  let j = null;
  try { j = JSON.parse(s); } catch { const m = s.match(/\{[\s\S]*\}/); if (m) try { j = JSON.parse(m[0]); } catch {} }
  if (j && typeof j.safe === 'boolean') return { safe: j.safe, reason: String(j.reason || '').replace(/\s+/g, ' ').slice(0, 80) };
  if (j && typeof j.safe === 'string') return { safe: /^(true|yes|safe)$/i.test(j.safe), reason: String(j.reason || '').slice(0, 80) };
  if (/\bunsafe\b|"safe"\s*:\s*false|(\bnot|n[’']t)\s+(\w+\s+)?safe\b/i.test(s)) return { safe: false, reason: '' };
  if (/\bsafe\b/i.test(s)) return { safe: true, reason: '' };
  return null; // couldn't tell
}

// Looks at one picture. Returns { safe, reason } or null if the AI couldn't answer.
export async function check(cfg, buf) {
  const url = cfg.url.replace(/\/+$/, '') + '/api/generate';
  const r = await net.post(url, { model: cfg.model, prompt: PROMPT, images: [buf.toString('base64')], stream: false, format: 'json', options: { temperature: 0 } }, { timeout: (cfg.timeout || 120) * 1000 });
  return verdict(r?.response);
}

// Asks the server which models it has, so Settings can say whether the setup works. Newer versions
// of Ollama also say what each one can do: `sees` is true or false, or null when it doesn't say.
export async function models(cfg) {
  const r = await net.json(cfg.url.replace(/\/+$/, '') + '/api/tags');
  return (r?.models || []).map(m => ({ name: String(m.name), sees: Array.isArray(m.capabilities) ? m.capabilities.includes('vision') : null }));
}
export const pick = (list, model) => list.find(m => m.name === model) || list.find(m => m.name === model + ':latest') || (model.includes(':') ? undefined : list.find(m => m.name.split(':')[0] === model));

// A model that only reads text might still answer "safe" about a picture it never saw. This asks
// first, and remembers the answer for a while.
let asked = { key: '', until: 0, blind: false };
export async function blind(cfg, now = Date.now()) {
  const key = cfg.url + ' ' + cfg.model;
  if (asked.key !== key || asked.until < now) asked = { key, until: now + 10 * 6e4, blind: pick(await models(cfg), cfg.model)?.sees === false };
  return asked.blind;
}
