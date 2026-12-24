// Tells addresses apart, for links that name one instead of a site. Every real connection is checked
// again by the app itself (Net.java), where the address is known for sure.
export const isIPv4 = s => /^(\d{1,3}\.){3}\d{1,3}$/.test(s) && s.split('.').every(n => +n < 256 && String(+n) === n);
function six(s) {
  s = String(s).toLowerCase(); const v4 = s.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/); if (v4) { if (!isIPv4(v4[2])) return null; const [a, b, c, d] = v4[2].split('.').map(Number); s = v4[1] + (a << 8 | b).toString(16) + ':' + (c << 8 | d).toString(16); }
  const halves = s.split('::'); if (halves.length > 2 || !/^[\da-f:]+$/.test(s)) return null;
  const [a, b] = halves.map(h => h ? h.split(':') : []), all = b ? [...a, ...new Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a;
  return all.length === 8 && all.every(g => /^[\da-f]{1,4}$/.test(g)) ? all.map(g => parseInt(g, 16)) : null;
}
export const isIPv6 = s => !!six(s);
export const isIP = s => isIPv4(s) ? 4 : isIPv6(s) ? 6 : 0;
const flat = (ip, kind) => kind === 'ipv4' ? ip.split('.').map(n => (+n).toString(2).padStart(8, '0')).join('') : six(ip).map(n => n.toString(2).padStart(16, '0')).join('');
export class BlockList { #no = []; addSubnet(ip, n, kind) { this.#no.push([kind, flat(ip, kind).slice(0, n)]); } check(ip, kind) { const f = flat(ip, kind); return this.#no.some(([k, start]) => k === kind && f.startsWith(start)); } }
export default { isIP, isIPv4, isIPv6, BlockList };
