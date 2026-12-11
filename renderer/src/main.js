import './styles.css';
import { createScene } from './scene.js';
import { createTree } from './tree.mjs';
import * as ui from './ui.js';
import { esc, setUnits } from './fmt.mjs';

const h = window.holo, $ = id => document.getElementById(id);
const S = { fast: {}, med: {}, slow: {}, set: { privacy: true, control: false, theme: '#39ff7a' } };
const HIST = {}, PH = {}, SN = new Map(), SC = new Map(), BYID = new Map(), PV = new Map();
const LK = new Set();
let alerts = [], CAT = {}, frames = [], paused = false, lastR = 0, lat = { hist: [], last: null }, markers = [], home = '', platform = '';

const hpush = (k, v, n = 120) => { const a = HIST[k] || (HIST[k] = []); a.push(+v || 0); if (a.length > n) a.shift(); };
const memPct = () => (S.fast.mem && S.fast.mem.total ? S.fast.mem.used / S.fast.mem.total * 100 : 0);
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 4500); }

/* ---------- data access for the tree ---------- */
const ERRLIKE = new Set(['smart', 'procDetail', 'firewall', 'latency', 'osInfo', 'cpuInfo', 'devices']);
function snap(name, args = {}, ttl = 60000) {
  const k = name + JSON.stringify(args); let e = SN.get(k); const now = Date.now();
  if (!e) { e = { v: null, t: 0, p: false }; SN.set(k, e); }
  if (!e.p && (e.v === null || now - e.t > ttl)) {
    e.p = true;
    const req = name === 'actionLog' ? h.invoke('action:log') : h.invoke('sys:snapshot', { name, args });
    req.then(v => { e.v = v; if (name === 'smart' && v && Array.isArray(v.attrs)) h.invoke('smart:record', { device: args.device, attrs: v.attrs.map(a => ({ id: a.id, value: a.value })) }).catch(() => {}); }).catch(err => { e.v = ERRLIKE.has(name) ? { error: String(err.message || err) } : []; }).finally(() => { e.t = Date.now(); e.p = false; render(true); });
  }
  return e.v;
}
function scanGet(kind, key) {
  const k = kind + '|' + key; let e = SC.get(k);
  if (!e) {
    e = { id: Math.random().toString(36).slice(2), k, data: null, progress: 'starting…' }; SC.set(k, e); BYID.set(e.id, e);
    h.invoke('scan:start', { id: e.id, kind, path: key }).catch(err => { e.data = []; e.progress = err.message; render(true); });
  }
  return e;
}
function preview(id, args) {
  const k = id + JSON.stringify(args); let e = PV.get(k);
  if (!e) { e = { v: null, p: true }; PV.set(k, e); h.invoke('action:preview', { id, args }).then(v => { e.v = v; }).catch(() => { e.v = { count: 0, bytes: 0, sample: [], note: 'not available' }; }).finally(() => { e.p = false; render(true); }); }
  return e.v;
}
function leaks() {
  const out = [];
  for (const [pid, p] of Object.entries(PH)) {
    const a = p.mem; if (a.length < 20) continue;
    let up = 0; for (let i = 1; i < a.length; i++) if (a[i] >= a[i - 1]) up++;
    const first = a[0], last = a[a.length - 1];
    if (up / (a.length - 1) >= .85 && first > 0 && last >= first * 1.05) out.push({ pid: +pid, name: p.name, growth: (last - first) / first * 100, perHour: (last - first) / first * 100 * (1200 / (a.length - 1)) });
  }
  return out.sort((a, b) => b.growth - a.growth);
}
function updatePH(list) {
  const seen = new Set();
  for (const p of list) { seen.add(p.pid); const e = PH[p.pid] || (PH[p.pid] = { cpu: [], mem: [], name: p.name }); e.cpu.push(p.cpu); e.mem.push(p.mem); if (e.cpu.length > 120) { e.cpu.shift(); e.mem.shift(); } }
  for (const k of Object.keys(PH)) if (!seen.has(+k)) delete PH[k];
}

/* ---------- actions (Control mode) ---------- */
function confirmAction(m, args) {
  return new Promise(res => {
    const el = $('modal');
    el.innerHTML = `<div class="mb"><h3>${esc(m.title)}</h3><p>${esc(m.desc)}</p><p class="mt">RISK: ${m.risk === 'H' ? 'HIGH' : m.risk === 'M' ? 'MEDIUM' : 'LOW'}${m.admin ? ' · NEEDS ADMINISTRATOR APPROVAL' : ''}${m.undoable ? ' · CAN BE UNDONE' : ''}</p><p class="mt">${esc(JSON.stringify(args))}</p>${m.typed ? '<input id="ct" placeholder="TYPE CONFIRM TO CONTINUE">' : ''}<div class="mbt"><button class="bt" id="cn">CANCEL</button><button class="bt danger" id="cy">CONFIRM</button></div></div>`;
    el.classList.add('on'); const done = v => { el.classList.remove('on'); res(v); };
    $('cn').onclick = () => done(false);
    $('cy').onclick = () => { if (m.typed && $('ct').value.trim().toUpperCase() !== 'CONFIRM') { $('ct').classList.add('bad'); return; } done(true); };
  });
}
async function act(id, args = {}) {
  if (!S.set.control) { toast('CONTROL MODE IS OFF — enable it in SETTINGS first'); return; }
  const m = CAT[id]; if (!m || !m.supported) { toast('This action is not supported on this system'); return; }
  if (!(await confirmAction(m, args))) return;
  const r = await h.invoke('action:run', { id, args });
  toast(r.ok ? '✔ ' + r.message : '✖ ' + r.error); SN.delete('actionLog{}'); PV.clear(); render(true, true);
}
async function undo(logId) { const r = await h.invoke('action:undo', { logId }); toast(r.ok ? '✔ ' + r.message : '✖ ' + r.error); SN.delete('actionLog{}'); render(true, true); }
async function setSetting(k, v) {
  if (k === 'control' && v && !(await confirmAction({ title: 'Enable Control mode', desc: 'Allows HoloCore to change system settings: end processes, control services, power, cleanup. Every action still asks for confirmation. It locks itself after the auto-lock time.', risk: 'M' }, {}))) { render(true, true); return; }
  try { S.set = await h.invoke('settings:set', { k, v }); } catch (e) { toast('Invalid value'); }
  applyTheme(); render(true, true);
}
async function ping(which) {
  const host = which === 'gateway' ? 'gateway' : S.set.pingHost;
  if (!host) { toast('Set a custom ping host in SETTINGS first'); return; }
  toast('Pinging…');
  try { const r = await h.invoke('net:ping', { host }); lat.last = r; lat.hist.push(r.ms >= 0 ? r.ms : 0); if (lat.hist.length > 60) lat.hist.shift(); toast(r.ms >= 0 ? r.host + ': ' + r.ms.toFixed(1) + ' ms' : 'No reply'); }
  catch (e) { toast('Ping failed: ' + e.message); }
  render(true, true);
}
async function dnsTest() { try { const r = await h.invoke('net:dnstest', { host: S.set.pingHost || 'example.com' }); toast(`${r.host} → ${r.address} (${r.ms} ms)`); } catch (e) { toast(e.message); } }

const SH = new Map();
function smartHist(dev, id) {
  const k = dev + '|' + id, e = SH.get(k) || { v: [], t: 0 }; SH.set(k, e);
  if (Date.now() - e.t > 10000) { e.t = Date.now(); h.invoke('smart:history', { device: dev, id }).then(v => { e.v = v.map(x => x.value); render(true); }).catch(() => {}); }
  return e.v;
}
const redact = o => JSON.parse(JSON.stringify(o, (k, v) => (S.set.privacy && /serial|mac|bssid|uuid/i.test(k) ? '(redacted)' : v)));
async function exportReport() {
  const get = n => { const e = [...SN.entries()].find(([k]) => k.startsWith(n)); return e ? e[1].v : null; };
  const rep = redact({ app: 'HoloCore', generated: new Date().toISOString(), privacy: S.set.privacy, system: get('osInfo'), cpu: get('cpuInfo'), memory: S.fast.mem, volumes: S.slow.fs, disks: get('diskLayout'), memorySlots: get('memLayout'), adapters: get('ifaces') });
  try { const r = await h.invoke('app:export', rep); toast(r.saved ? 'Report saved: ' + r.path : 'Export cancelled'); } catch (e) { toast('Export failed: ' + e.message); }
}
async function rdns(ip) { try { const r = await h.invoke('net:rdns', { ip }); toast(r.names.length ? ip + ' → ' + r.names.join(', ') : ip + ' has no reverse DNS name'); } catch (e) { toast(e.message); } }
async function checkUpdates() { toast('Checking for updates…'); try { toast(await h.invoke('update:check')); } catch (e) { toast(e.message); } }
async function clearData() {
  if (!(await confirmAction({ title: 'Clear all saved data', desc: 'Deletes saved history, SMART history and the action log. Settings are kept.', risk: 'M' }, {}))) return;
  await h.invoke('data:clear'); Object.keys(HIST).forEach(k => delete HIST[k]); SN.clear(); SH.clear(); toast('Saved history and logs cleared'); render(true, true);
}
const tree = createTree({
  refresh: () => render(true, true), smartHist, exportReport, rdns, checkUpdates, clearData,
  S: () => S, hist: k => HIST[k] || [], pidHist: pid => PH[pid] || { cpu: [], mem: [] }, snap, scan: scanGet,
  cancelScan: (k, key) => { const e = SC.get(k + '|' + key); if (e) { h.invoke('scan:cancel', { id: e.id }); } }, rescan: (k, key) => { SC.delete(k + '|' + key); render(true, true); },
  preview, act, reveal: p => h.invoke('fs:reveal', { path: p }).catch(() => toast('Cannot open that path')), leaks, alerts: () => alerts, undo, setSetting, ping, dnsTest, lat: () => lat, home: () => home
});

/* ---------- scene + navigation ---------- */
const scene = createScene($('gl'));
const view = $('view'), vb = view.querySelector('.vb');
const plain = () => !!S.set.plainMode;
const top = () => frames[frames.length - 1] || (plain() ? rootFrame : null);
let rootFrame = null;
function applyTheme() { const c = S.set.theme || '#39ff7a'; setUnits({ temp: S.set.tempUnit || 'C', bytes: S.set.byteUnits || 'iec' });
  document.body.classList.toggle('plain', plain()); $('gl').style.display = plain() ? 'none' : 'block'; rootFrame = tree.root(); document.documentElement.style.setProperty('--c', c); scene.setColor(c); ui.setTheme(c); scene.setReduce(!!S.set.reduceMotion); }

function go(f) { if (f && f.build) { frames.push(f); onNav(); } }
function setFrames(fs) { frames = fs; onNav(); }
function back() { if (frames.length) { frames.pop(); onNav(); } }

function clearMarks() { markers.forEach(m => m.el.remove()); markers = []; }
function addMark(label, pos, fn, big) {
  const el = document.createElement('div'); el.className = 'hs' + (big ? ' big' : ''); el.innerHTML = '<span>' + esc(label) + '</span>'; el.onclick = () => fn();
  $('marks').appendChild(el); markers.push({ el, pos });
}
function onNav() {
  const f = top(), lvl = frames.length;
  const topics = [...new Set(frames.flatMap(x => x.needs || []))];
  h.invoke('sys:need', { topics }).catch(e => console.error('need failed', e.message));
  clearMarks();
  const mi = frames[0] && frames[0].model != null ? frames[0].model : null;
  scene.focus(mi, Math.max(1, lvl));
  if (lvl === 0 && plain()) { $('hint').textContent = 'PLAIN MODE · CLICK AN ITEM TO OPEN IT · ESC TO GO BACK'; }
  else if (lvl === 0) {
    tree.models.forEach((m, i) => addMark(m.title, () => scene.project(i, [0, 1.5, 0]), () => go(m.go()), true));
    $('hint').textContent = 'CLICK A GLOWING POINT TO ZOOM IN · DRAG TO WHIRL · ESC TO GO BACK';
  } else if (lvl === 1 && mi != null) {
    try { const l = f.build().find(x => x.t === 'list'); (l ? l.items : []).filter(i => i.hot).forEach(i => addMark(i.title, () => scene.project(mi, i.hot), () => go(i.go()))); } catch {}
    $('hint').textContent = 'CLICK A SUBSYSTEM POINT OR PICK ONE FROM THE LIST';
  } else $('hint').textContent = 'CLICK ANY ROW TO ZOOM DEEPER · ESC TO GO BACK';
  $('bBack').style.visibility = lvl ? 'visible' : 'hidden';
  const bc = $('bc'); bc.innerHTML = ['HOME', ...frames.map(x => x.title)].map((t, i) => `<span data-i="${i}">${esc(t)}</span>`).join('<b>›</b>') + (lvl ? ` <b>·</b> LEVEL ${lvl}` : '');
  view.classList.toggle('on', lvl > 0 || plain()); view.classList.toggle('wide', lvl >= 2 || plain()); $('vt').textContent = f ? f.title : '';
  vb.scrollTop = 0; render(true, true);
}
function render(force, hard) {
  const now = performance.now(); if (!force && now - lastR < 900) return; lastR = now;
  const f = top(); if (!f) return;
  const ae = document.activeElement, qk = ae && ae.dataset && (ae.dataset.q !== undefined ? 'q' + ae.dataset.q : ae.dataset.f !== undefined && ae.tagName === 'INPUT' && ae.type !== 'checkbox' ? 'f' + ae.dataset.f : null), pos = qk && ae.selectionStart;
  if (!hard && ae && ae.tagName === 'SELECT') return;
  const sc = vb.scrollTop; let blocks;
  try { blocks = f.build(); } catch (e) { blocks = [{ t: 'note', text: 'ERROR: ' + e.message }]; }
  const ts = [...vb.querySelectorAll('.ts')].map(x => x.scrollTop);
  vb.innerHTML = ui.html(blocks, f); ui.after(vb); vb.scrollTop = sc;
  vb.querySelectorAll('.ts').forEach((x, i) => { if (ts[i]) x.scrollTop = ts[i]; });
  if (qk) { const el = qk[0] === 'q' ? vb.querySelector(`[data-q="${qk.slice(1)}"]`) : vb.querySelector(`[data-f="${qk.slice(1)}"]`); if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch {} } }
  if (frames.length === 1 && markers.length === 0 && frames[0].model != null) onNav();
}

view.addEventListener('click', e => {
  const a = e.target.closest('[data-a]'); if (a) { const r = ui.act(+a.dataset.a); if (r && r.build) go(r); else if (r && r.then) r.then(() => {}); return; }
  const s = e.target.closest('[data-s]'); if (s) { ui.sortClick(top(), s.dataset.s); render(true, true); return; }
  const tm = e.target.closest('canvas[data-tm]'); if (tm) { const f = ui.tmHit(tm, e); if (f) go(f); }
});
view.addEventListener('input', e => { if (e.target.dataset.q !== undefined) { ui.filter(top(), +e.target.dataset.q, e.target.value); render(true, true); } });
view.addEventListener('change', e => {
  const d = e.target.dataset.f; if (d === undefined) return;
  ui.formSet(+d, e.target.type === 'checkbox' ? e.target.checked : e.target.value);
});
$('bc').addEventListener('click', e => { const s = e.target.closest('span[data-i]'); if (!s) return; frames = frames.slice(0, +s.dataset.i); onNav(); });
$('bBack').onclick = back;
$('bMini').onclick = () => h.invoke('win:mini');
$('bPause').onclick = () => { paused = !paused; $('bPause').textContent = paused ? '▶' : '❚❚'; toast(paused ? 'LIVE UPDATES PAUSED' : 'LIVE UPDATES RESUMED'); };

/* dock */
tree.docks.forEach(d => {
  const b = document.createElement('button'); b.className = 'dk'; b.id = 'dk-' + d.id; b.innerHTML = d.icon + '<span>' + d.title + '</span>';
  b.onclick = () => setFrames([d.go()]); $('dock').appendChild(b);
});
function badge() { const b = $('dk-alerts'); b.querySelector('em') && b.querySelector('em').remove(); if (alerts.length) { const e = document.createElement('em'); e.textContent = Math.min(alerts.length, 99); b.appendChild(e); } }

/* search */
const q = $('q'), sr = $('sr');
q.addEventListener('input', () => {
  const r = tree.search(q.value); sr.style.display = r.length ? 'block' : 'none';
  sr.innerHTML = r.map((x, i) => `<div data-i="${i}">${esc(x.label)}<small>${x.kind}</small></div>`).join(''); sr._r = r;
});
sr.addEventListener('click', e => { const d = e.target.closest('[data-i]'); if (!d) return; const r = sr._r[+d.dataset.i]; sr.style.display = 'none'; q.value = ''; q.blur(); setFrames(r.path()); });
addEventListener('keydown', e => {
  const typing = /INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '');
  if (e.key === 'Escape') { if ($('modal').classList.contains('on')) { $('cn') && $('cn').click(); return; } if (typing) { document.activeElement.blur(); sr.style.display = 'none'; return; } back(); }
  if (typing) return;
  if (e.key === 'Backspace') back();
  else if (e.key === 'Home') setFrames([]);
  else if (e.key === '/' || (e.key === 'k' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); q.focus(); }
  else if (e.key === ' ') { e.preventDefault(); $('bPause').click(); }
  else if (/^[1-4]$/.test(e.key)) setFrames([tree.models[+e.key - 1].go()]);
});

/* background drag = whirl */
let dragging = false, lx = 0;
$('gl').addEventListener('pointerdown', e => { dragging = true; lx = e.clientX; });
addEventListener('pointerup', () => { dragging = false; });
addEventListener('pointermove', e => { if (dragging && frames.length === 0) { scene.drag(e.clientX - lx); lx = e.clientX; } });
addEventListener('resize', () => scene.resize());

/* ---------- live events ---------- */
h.on('sys:tick', m => {
  if (paused) return; const d = m.d;
  if (m.tier === 'fast') {
    S.fast = d; hpush('cpu', d.cpu.pct); d.cpu.cores.forEach((v, i) => hpush('core' + i, v)); hpush('mem', memPct()); hpush('swap', d.mem.swapTotal ? d.mem.swapUsed / d.mem.swapTotal * 100 : 0);
    hpush('ior', d.io.r); hpush('iow', d.io.w); d.net.forEach(n => { hpush('rx:' + n.iface, n.rx); hpush('tx:' + n.iface, n.tx); });
  } else if (m.tier === 'medium') {
    S.med = { ...S.med, ...d }; tree.sensors().forEach(s => hpush('t:' + s.k, s.v));
    const g = d.gpu || []; g.forEach((x, i) => hpush('gpu' + i, x.utilizationGpu || 0)); if (d.procs) { updatePH(d.procs); leaks().forEach(l => { if (!LK.has(l.pid)) { LK.add(l.pid); alerts.unshift({ ts: Date.now(), key: 'leak' + l.pid, msg: `Possible memory leak: ${l.name} (PID ${l.pid}) grew ${l.growth.toFixed(0)}%` }); badge(); toast('⚠ Possible memory leak: ' + l.name); } }); }
  } else S.slow = { ...S.slow, ...d };
  render();
});
h.on('alert:fired', a => { alerts.unshift(a); if (alerts.length > 200) alerts.pop(); badge(); toast('⚠ ' + a.msg); });
h.on('scan:progress', m => { const e = BYID.get(m.id); if (e) { e.progress = m.msg; render(); } });
h.on('scan:done', m => { const e = BYID.get(m.id); if (e) { e.data = m.error ? [] : m.data; e.progress = m.error || ''; render(true, true); } });
h.on('settings:changed', s => { S.set = s; applyTheme(); });
h.on('control:locked', () => toast('CONTROL MODE LOCKED (auto-lock)'));

/* ---------- frame loop ---------- */
let last = 0;
function loop(t) {
  requestAnimationFrame(loop);
  if (document.hidden) return;
  if (frames.length >= 2 && t - last < 33) return;
  const dt = Math.min(.05, (t - last) / 1000 || .016); last = t;
  if (!plain()) scene.frame(S, t / 1000, dt);
  markers.forEach(m => { const p = m.pos(); m.el.style.transform = `translate(${p.x - 15}px,${p.y - 15}px)`; m.el.style.opacity = p.v ? 1 : 0; m.el.style.pointerEvents = p.v ? 'auto' : 'none'; });
}
(async () => {
  try {
    S.set = await h.invoke('settings:get');
    const info = await h.invoke('app:info'); platform = info.platform; home = info.home || ''; $('host').textContent = 'PC MANAGER · ' + platform.toUpperCase() + ' · v' + info.version;
    CAT = Object.fromEntries((await h.invoke('action:list')).map(a => [a.id, a]));
  } catch (e) { toast('Startup error: ' + e.message); }
  applyTheme(); scene.resize(); onNav(); requestAnimationFrame(loop);
})();
