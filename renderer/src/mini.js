// Lightweight floating window: plain 2D canvas, no WebGL.
const h = window.holo, cv = document.getElementById('c'), g = cv.getContext('2d');
let set = { miniLayout: 'rings', theme: '#39ff7a' }, fast = null, med = {}, slow = {}, peak = 1e6;
const H = { cpu: [], mem: [] };
const push = (a, v) => { a.push(v); if (a.length > 60) a.shift(); };
const B = n => { const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; } return n.toFixed(i ? 1 : 0) + u[i]; };
const col = p => p > 90 ? '#ff3b3b' : p > 75 ? '#ffb31a' : set.theme;
function apply(s) { set = { ...set, ...s }; document.documentElement.style.setProperty('--c', set.theme); }
h.invoke('settings:get').then(apply);
h.on('settings:changed', apply);
h.on('sys:tick', m => {
  if (m.tier === 'fast') { fast = m.d; push(H.cpu, m.d.cpu.pct); push(H.mem, m.d.mem.total ? m.d.mem.used / m.d.mem.total * 100 : 0); }
  else if (m.tier === 'medium') med = { ...med, ...m.d }; else slow = { ...slow, ...m.d };
  draw();
});
function ring(x, y, r, p, label, sub) {
  g.lineWidth = 5; g.strokeStyle = 'rgba(255,255,255,.12)'; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke();
  g.strokeStyle = col(p); g.beginPath(); g.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.min(1, p / 100) * 6.283); g.stroke();
  g.fillStyle = col(p); g.textAlign = 'center'; g.font = 'bold 12px monospace'; g.fillText(Math.round(p), x, y + 4);
  g.font = '9px monospace'; g.fillStyle = '#cfe'; g.fillText(label, x, y + r + 14); if (sub) { g.fillStyle = '#8fb'; g.fillText(sub, x, y + r + 25); }
}
function line(a, c, y0, hh) { g.strokeStyle = c; g.lineWidth = 1.5; g.beginPath(); a.forEach((v, i) => { const x = 8 + i * (222 / 59), y = y0 + hh - v / 100 * hh; i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); }
function draw() {
  g.clearRect(0, 0, 238, 114); if (!fast) return;
  const cpu = fast.cpu.pct, mem = fast.mem.total ? fast.mem.used / fast.mem.total * 100 : 0;
  const disk = Math.max(0, ...((slow.fs || []).map(v => v.use || 0))), rate = (fast.net || []).reduce((a, n) => a + n.rx + n.tx, 0); peak = Math.max(peak * .999, rate, 1e5);
  const t = med.temp && med.temp.main != null ? med.temp.main + '°C' : '';
  if (set.miniLayout === 'ticker') {
    g.textAlign = 'left'; g.fillStyle = col(cpu); g.font = 'bold 13px monospace'; g.fillText('CPU ' + cpu.toFixed(0) + '%', 10, 28);
    g.fillStyle = col(mem); g.fillText('RAM ' + mem.toFixed(0) + '%', 10, 50); g.fillStyle = '#cfe'; g.font = '12px monospace';
    g.fillText('▼ ' + B((fast.net || []).reduce((a, n) => a + n.rx, 0)) + '/s', 10, 72); g.fillText('▲ ' + B((fast.net || []).reduce((a, n) => a + n.tx, 0)) + '/s', 10, 90);
    g.fillStyle = col(disk); g.fillText('DSK ' + disk.toFixed(0) + '%  ' + t, 10, 108);
  } else if (set.miniLayout === 'graph') {
    line(H.cpu, set.theme, 8, 40); line(H.mem, '#ffb31a', 8, 40);
    g.textAlign = 'left'; g.font = '10px monospace'; g.fillStyle = set.theme; g.fillText('CPU ' + cpu.toFixed(0) + '%', 8, 64); g.fillStyle = '#ffb31a'; g.fillText('RAM ' + mem.toFixed(0) + '%', 88, 64);
    g.fillStyle = '#cfe'; g.fillText('▼' + B((fast.net || []).reduce((a, n) => a + n.rx, 0)) + '/s  ▲' + B((fast.net || []).reduce((a, n) => a + n.tx, 0)) + '/s', 8, 84); g.fillText('DSK ' + disk.toFixed(0) + '%  ' + t, 8, 102);
  } else {
    ring(30, 40, 20, cpu, 'CPU'); ring(90, 40, 20, mem, 'RAM'); ring(150, 40, 20, disk, 'DSK'); ring(210, 40, 20, rate / peak * 100, 'NET', B(rate) + '/s');
    if (t) { g.textAlign = 'center'; g.fillStyle = '#cfe'; g.font = '9px monospace'; g.fillText('TEMP ' + t, 119, 106); }
  }
}
cv.addEventListener('dblclick', () => h.invoke('win:expand'));
cv.addEventListener('contextmenu', e => { e.preventDefault(); h.invoke('win:miniMenu'); });
