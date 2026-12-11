// Turns tree blocks into HTML, draws canvases (graphs, treemap) and keeps click handlers.
import { esc, col, squarify } from './fmt.mjs';

let ACT = [], GR = [], FORM = [], THEME = '#39ff7a';
export const setTheme = c => { THEME = c; };
const reg = fn => ACT.push(fn) - 1;
export const act = i => (ACT[i] ? ACT[i]() : null);
export const formSet = (i, v) => FORM[i] && FORM[i].set(v);

function tstate(frame, bi) {
  return frame.st['t' + bi] || (frame.st['t' + bi] = { sort: frame.st.sort ?? 0, dir: frame.st.dir ?? 1, q: '' });
}
export function sortClick(frame, key) {
  const [bi, ci] = key.split(':').map(Number), s = tstate(frame, bi);
  if (s.sort === ci) s.dir *= -1; else { s.sort = ci; s.dir = 1; }
}
export const filter = (frame, bi, v) => { tstate(frame, bi).q = v; };

export function html(blocks, frame) {
  ACT = []; GR = []; FORM = [];
  return blocks.map((b, bi) => block(b, frame, bi)).join('');
}

function block(b, frame, bi) {
  switch (b.t) {
    case 'kv': return '<div class="kv">' + b.rows.map(r => `<div><span>${esc(r[0])}</span><b>${esc(r[1])}</b></div>`).join('') + '</div>';
    case 'note': return b.text ? `<div class="note">${esc(b.text)}</div>` : '';
    case 'ring': {
      const p = Math.max(0, Math.min(100, b.pct)), c = col(b.inv ? 100 - p : p);
      return `<div class="rg"><svg viewBox="0 0 110 110"><circle cx="55" cy="55" r="46" class="rt"/><circle cx="55" cy="55" r="46" class="rv" style="stroke:${c};stroke-dasharray:${(p * 2.89).toFixed(1)} 289" transform="rotate(-90 55 55)"/><text x="55" y="62" text-anchor="middle" style="fill:${c}">${Math.round(p)}%</text></svg><div class="rl"><b>${esc(b.label)}</b><small>${esc(b.sub || '')}</small></div></div>`;
    }
    case 'graph': GR.push(b); return `<div class="gr"><canvas data-gi="${GR.length - 1}"></canvas><small>${esc(b.label)}</small></div>`;
    case 'list': return '<div class="ls">' + b.items.map(it => {
      const id = it.go ? reg(it.go) : -1;
      return `<div class="li${it.go ? ' ck' : ''}" ${id >= 0 ? `data-a="${id}"` : ''}><div class="lt"><b>${esc(it.title)}</b><small>${esc(it.sub || '')}</small></div>${it.pct != null ? `<u><s style="width:${Math.min(100, it.pct)}%;background:${col(it.pct)}"></s></u>` : ''}<i>${esc(it.right || '')}</i></div>`;
    }).join('') + '</div>';
    case 'btns': return '<div class="bs">' + b.items.map(it => `<button class="bt${it.danger ? ' danger' : ''}" data-a="${reg(it.act)}">${esc(it.l)}</button>`).join('') + '</div>';
    case 'table': {
      const st = tstate(frame, bi), q = st.q.toLowerCase();
      let rows = b.rows.slice();
      if (q) rows = rows.filter(r => b.cols.some(c => String(c.v(r) ?? '').toLowerCase().includes(q)));
      const c = b.cols[st.sort] || b.cols[0];
      rows.sort((x, y) => { const a = c.s(x), z = c.s(y); return (typeof a === 'number' && typeof z === 'number' ? a - z : String(a ?? '').localeCompare(String(z ?? ''))) * st.dir; });
      const shown = rows.slice(0, 400);
      return `<div class="tw"><input class="flt" data-q="${bi}" placeholder="FILTER · ${rows.length} / ${b.rows.length} ROWS" value="${esc(st.q)}"><div class="ts"><table><thead><tr>${b.cols.map((cc, i) => `<th data-s="${bi}:${i}">${esc(cc.l)}${st.sort === i ? (st.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead><tbody>` +
        shown.map(r => `<tr${b.go ? ` class="ck" data-a="${reg(() => b.go(r))}"` : ''}>${b.cols.map(cc => `<td>${esc(cc.v(r))}</td>`).join('')}</tr>`).join('') +
        `</tbody></table></div>${rows.length > 400 ? `<small class="mt">SHOWING FIRST 400 OF ${rows.length} — USE THE FILTER</small>` : ''}</div>`;
    }
    case 'bars': {
      const mxv = Math.max(1, ...b.items.map(i => i.value));
      return `<div class="bars"><small>${esc(b.title || '')}</small>${b.items.map(i => `<div class="bar"><span>${esc(i.label)}</span><u><s style="width:${i.value / mxv * 100}%;background:${col(i.value / mxv * 100)}"></s></u><i>${esc(i.value)}</i></div>`).join('')}</div>`;
    }
    case 'treemap': GR.push(b); return `<canvas class="tm" data-tm data-gi="${GR.length - 1}"></canvas>`;
    case 'form': return '<div class="fm">' + b.items.map(it => {
      const id = FORM.push(it) - 1;
      if (it.type === 'toggle') return `<label class="fr"><span>${esc(it.label)}</span><input type="checkbox" data-f="${id}" ${it.value ? 'checked' : ''}></label>`;
      if (it.type === 'select') return `<label class="fr"><span>${esc(it.label)}</span><select data-f="${id}">${it.options.map(o => `<option ${o === it.value ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
      return `<label class="fr"><span>${esc(it.label)}</span><input type="${it.type}" data-f="${id}" value="${esc(it.value ?? '')}"></label>`;
    }).join('') + '</div>';
    default: return '';
  }
}

/* ---------- canvases ---------- */
function size(cv) { const dp = Math.min(devicePixelRatio || 1, 2), w = cv.clientWidth, h = cv.clientHeight; cv.width = w * dp; cv.height = h * dp; const g = cv.getContext('2d'); g.setTransform(dp, 0, 0, dp, 0, 0); return [g, w, h]; }
function drawGraph(cv, b) {
  const [g, w, h] = size(cv); if (!w) return;
  g.strokeStyle = 'rgba(128,255,170,.13)'; g.lineWidth = 1;
  for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(0, h * i / 4); g.lineTo(w, h * i / 4); g.stroke(); }
  b.series.forEach(s => {
    const a = s.get() || [], max = b.max || 100; if (a.length < 2) return;
    g.strokeStyle = s.color === 'main' ? THEME : s.color; g.shadowColor = g.strokeStyle; g.shadowBlur = 6; g.lineWidth = 2; g.beginPath();
    a.forEach((v, i) => { const x = s.full ? w * i / Math.max(1, a.length - 1) : w * (i / 119) + w * (1 - (a.length - 1) / 119), y = h - Math.min(1, v / max) * (h - 4) - 2; i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.stroke(); g.shadowBlur = 0;
  });
  g.fillStyle = 'rgba(220,255,235,.55)'; g.font = '10px monospace'; g.fillText(String(Math.round(b.max)), 4, 11);
}
function drawTree(cv, b) {
  const [g, w, h] = size(cv); if (!w) return;
  const items = b.items.filter(i => i.size > 0); if (!items.length) { g.fillStyle = THEME; g.fillText('EMPTY', 10, 20); return; }
  const rects = squarify(items, 0, 0, w, h); cv._r = rects;
  rects.forEach((r, i) => {
    g.fillStyle = THEME; g.globalAlpha = .08 + .3 * (1 - i / rects.length); g.fillRect(r.rx + 1, r.ry + 1, r.rw - 2, r.rh - 2);
    g.globalAlpha = r.go ? .9 : .4; g.strokeStyle = THEME; g.strokeRect(r.rx + 1.5, r.ry + 1.5, r.rw - 3, r.rh - 3); g.globalAlpha = 1;
    if (r.rw > 60 && r.rh > 18) { g.fillStyle = '#eafff2'; g.font = '11px monospace'; g.fillText(String(r.name).slice(0, Math.floor(r.rw / 7)), r.rx + 6, r.ry + 14); }
  });
}
export function after(root) {
  root.querySelectorAll('canvas[data-gi]').forEach(cv => { const b = GR[+cv.dataset.gi]; if (b) b.t === 'treemap' ? drawTree(cv, b) : drawGraph(cv, b); });
}
export function tmHit(cv, ev) {
  const r = cv.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
  const hit = (cv._r || []).find(q => x >= q.rx && x <= q.rx + q.rw && y >= q.ry && y <= q.ry + q.rh);
  return hit && hit.go ? hit.go() : null;
}
