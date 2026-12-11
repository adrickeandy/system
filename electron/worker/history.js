'use strict';
// Metric history: a fine ring (last hour, per sample) and a coarse 1-minute series (kept for N days, persisted to disk).
const fs = require('fs');
class History {
  constructor() { this.fine = {}; this.coarse = {}; this.acc = {}; this.days = 30; this.keepCoarse = true; }
  add(metric, ts, v) {
    if (!isFinite(v)) return;
    const f = this.fine[metric] || (this.fine[metric] = []); f.push([ts, v]); if (f.length > 3600) f.shift();
    if (!this.keepCoarse) return;
    const m = Math.floor(ts / 60000), a = this.acc[metric];
    if (a && a.m !== m) {
      const c = this.coarse[metric] || (this.coarse[metric] = []); c.push([a.m * 60000, a.s / a.n]);
      const max = this.days * 1440; if (c.length > max) c.splice(0, c.length - max); this.acc[metric] = null;
    }
    const b = this.acc[metric] || (this.acc[metric] = { m, s: 0, n: 0 }); b.s += v; b.n++;
  }
  // returns {from,to,values[]} averaged into at most maxPts buckets
  get(metric, rangeSec, maxPts = 240, now = Date.now()) {
    const from = now - rangeSec * 1000, src = (rangeSec <= 3600 ? this.fine[metric] : this.coarse[metric]) || [];
    const pts = src.filter(p => p[0] >= from);
    if (!pts.length) return { from, to: now, values: [] };
    const step = Math.max(1, Math.ceil(pts.length / maxPts)), values = [];
    for (let i = 0; i < pts.length; i += step) { let s = 0, n = 0; for (let j = i; j < Math.min(pts.length, i + step); j++) { s += pts[j][1]; n++; } values.push(s / n); }
    return { from, to: now, values };
  }
  save(file) { try { fs.writeFileSync(file, JSON.stringify({ v: 1, coarse: this.coarse })); return true; } catch { return false; } }
  load(file) {
    try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); if (j && j.v === 1 && j.coarse) { this.coarse = j.coarse; this.prune(); return true; } } catch {}
    return false;
  }
  prune(now = Date.now()) { const cut = now - this.days * 86400000; for (const k of Object.keys(this.coarse)) this.coarse[k] = this.coarse[k].filter(p => p[0] >= cut); }
  clear() { this.fine = {}; this.coarse = {}; this.acc = {}; }
}
module.exports = { History };
