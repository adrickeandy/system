// Formatting helpers + treemap layout (pure functions, no DOM).
let U = { temp: 'C', bytes: 'iec' };
export const setUnits = u => { U = { ...U, ...u }; };
export const B = n => {
  n = +n; if (!isFinite(n)) return '-';
  const si = U.bytes === 'si', base = si ? 1000 : 1024, u = si ? ['B', 'kB', 'MB', 'GB', 'TB', 'PB'] : ['B', 'KB', 'MB', 'GB', 'TB', 'PB']; let i = 0;
  while (Math.abs(n) >= base && i < 5) { n /= base; i++; }
  return n.toFixed(i ? 1 : 0) + ' ' + u[i];
};
export const TEMP = v => (v == null || !isFinite(v) ? '-' : U.temp === 'F' ? Math.round(v * 9 / 5 + 32) + ' °F' : Math.round(v * 10) / 10 + ' °C');
export const P = (v, d = 0) => (+v || 0).toFixed(d) + '%';
export const HZ = m => !m ? '-' : m >= 1000 ? (m / 1000).toFixed(2) + ' GHz' : Math.round(m) + ' MHz';
export const DUR = s => { s = +s || 0; const d = s / 86400 | 0, h = s % 86400 / 3600 | 0, m = s % 3600 / 60 | 0; return (d ? d + 'd ' : '') + h + 'h ' + m + 'm'; };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const col = p => p > 90 ? '#ff3b3b' : p > 75 ? '#ffb31a' : 'var(--c)';

// Squarified treemap. items: [{size,...}] sorted descending, all size > 0. Returns items + rx,ry,rw,rh.
export function squarify(items, x, y, w, h) {
  const tot = items.reduce((a, i) => a + i.size, 0) || 1, area = w * h;
  const arr = items.map(i => ({ ...i, a: i.size / tot * area })), out = [];
  let row = [], rx = x, ry = y, rw = w, rh = h;
  const worst = (r, s) => { const sum = r.reduce((a, i) => a + i.a, 0), mx = Math.max(...r.map(i => i.a)), mn = Math.min(...r.map(i => i.a)); return Math.max(s * s * mx / (sum * sum), sum * sum / (s * s * mn)); };
  const layout = r => {
    const sum = r.reduce((a, i) => a + i.a, 0);
    if (rw >= rh) { const cw = sum / rh; let cy = ry; r.forEach(i => { const hh = i.a / cw; out.push({ ...i, rx, ry: cy, rw: cw, rh: hh }); cy += hh; }); rx += cw; rw -= cw; }
    else { const ch = sum / rw; let cx = rx; r.forEach(i => { const ww = i.a / ch; out.push({ ...i, rx: cx, ry, rw: ww, rh: ch }); cx += ww; }); ry += ch; rh -= ch; }
  };
  arr.forEach(it => { const s = Math.min(rw, rh); const nr = [...row, it]; if (row.length && worst(nr, s) > worst(row, s)) { layout(row); row = [it]; } else row = nr; });
  if (row.length) layout(row);
  return out;
}
