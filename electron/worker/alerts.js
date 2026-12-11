'use strict';
// Threshold alert engine with hold times, cooldowns and editable thresholds.
const DEFCFG = { cpu: 90, mem: 90, swap: 80, disk: 90, temp: 85, batt: 15, hogCpu: 50, cooldownMs: 60000 };
function createAlerts(emit, now = () => Date.now(), cfg0 = {}) {
  const cfg = { ...DEFCFG, ...cfg0 }, since = {}, cool = {}, ports = new Set();
  let baseline = false;
  function rule(key, cond, msg, hold = 0, cd = cfg.cooldownMs) {
    const t = now();
    if (!cond) { delete since[key]; return; }
    if (since[key] === undefined) since[key] = t;
    if (t - since[key] >= hold && (cool[key] === undefined || t - cool[key] >= cd)) { cool[key] = t; emit({ key, msg, ts: t }); }
  }
  return {
    setCfg(o) { Object.assign(cfg, o); },
    fast(d) {
      rule('cpu', d.cpu.pct > cfg.cpu, `CPU load ${d.cpu.pct.toFixed(0)}% for 30 s`, 30000);
      const mp = d.mem.total ? d.mem.used / d.mem.total * 100 : 0;
      rule('mem', mp > cfg.mem, `Memory ${mp.toFixed(0)}% used`);
      const sp = d.mem.swapTotal ? d.mem.swapUsed / d.mem.swapTotal * 100 : 0;
      rule('swap', sp > cfg.swap, `Swap ${sp.toFixed(0)}% used`);
    },
    medium(d) {
      if (d.temp && d.temp.main != null) rule('temp', d.temp.main > cfg.temp, `CPU temperature ${d.temp.main} °C`);
      const b = d.battery;
      if (b && b.hasBattery) rule('batt', b.percent < cfg.batt && !b.isCharging, `Battery low (${b.percent}%)`);
      if (d.procs) {
        const live = new Set();
        for (const p of d.procs) { const k = 'hog' + p.pid; live.add(k); rule(k, p.cpu > cfg.hogCpu, `${p.name} (PID ${p.pid}) using ${p.cpu.toFixed(0)}% CPU for 2 min`, 120000, 600000); }
        for (const k of Object.keys(since)) if (k.startsWith('hog') && !live.has(k)) delete since[k];
      }
    },
    slow(d) { (d.fs || []).forEach(v => rule('disk' + v.mount, v.use > cfg.disk, `Disk ${v.mount} ${v.use.toFixed(0)}% full`, 0, 600000)); },
    // alert when a new port starts listening on all interfaces (first sample is the baseline)
    listen(conns) {
      const cur = conns.filter(c => /LISTEN/i.test(c.state) && ['0.0.0.0', '::', '*', ''].includes(c.localAddress));
      for (const c of cur) {
        const k = c.protocol + ':' + c.localPort;
        if (!ports.has(k)) { ports.add(k); if (baseline) emit({ key: 'port' + k, msg: `New listening port ${c.localPort}/${c.protocol} (${c.process || 'unknown process'}) is reachable from the network`, ts: now() }); }
      }
      baseline = true;
    },
    smart(disks) { (disks || []).forEach(d => { const s = String(d.smartStatus || '').toLowerCase(); if (s && !['ok', 'unknown', 'n/a', 'passed'].includes(s)) rule('smart' + d.device, true, `SMART health warning on ${d.name || d.device}: ${d.smartStatus}`, 0, 6 * 3600000); }); }
  };
}
module.exports = { createAlerts, DEFCFG };
