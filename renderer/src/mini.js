// Mini window: lightweight 2D canvas, no WebGL.
const c = document.getElementById('c'), g = c.getContext('2d');
const d = { load: 0, mem: 0, net: 0 };
const ring = (x, label, p, rim) => {
  g.lineWidth = 6; g.strokeStyle = 'rgba(0,229,255,.15)'; g.beginPath(); g.arc(x, 55, 26, 0, 7); g.stroke();
  g.strokeStyle = p > 90 ? '#ff4455' : p > 70 ? '#ffb020' : '#35ffb0';
  g.beginPath(); g.arc(x, 55, 26, -Math.PI / 2, -Math.PI / 2 + (Math.min(p, 100) / 100) * Math.PI * 2); g.stroke();
  g.fillStyle = '#9ff'; g.font = '11px monospace'; g.textAlign = 'center'; g.fillText(rim, x, 59); g.fillText(label, x, 100);
};
const draw = () => { g.clearRect(0, 0, 220, 110); ring(40, 'CPU', d.load, Math.round(d.load) + ''); ring(110, 'RAM', d.mem, Math.round(d.mem) + ''); ring(180, 'NET', Math.min(d.net / 1e5, 100), (d.net / 1e6).toFixed(1)); };
const merge = (m) => { if (m.load != null) d.load = m.load; if (m.mem) d.mem = (m.mem.used / m.mem.total) * 100; if (m.net) d.net = m.net.rx + m.net.tx; draw(); };
if (window.holo) { window.holo.onTick(merge); window.holo.invoke('sys:snapshot').then(merge); }
else setInterval(() => merge({ load: Math.random() * 100, mem: { used: 5, total: 8 }, net: { rx: Math.random() * 3e6, tx: 0 } }), 1000);
c.addEventListener('dblclick', () => window.holo?.invoke('win:main'));
draw();
