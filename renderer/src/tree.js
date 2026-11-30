// Data-driven navigation tree. Level = path length: 0 models, 1 subsystems, 2 items, 3 item interface.
const P = (v) => Math.round(v || 0) + '%';
const GB = (b) => ((b || 0) / 1073741824).toFixed(1) + ' GB';
export const RATE = (b = 0) => (b > 1e6 ? (b / 1e6).toFixed(1) + ' MB/s' : (b / 1e3).toFixed(0) + ' KB/s');
const it = (id, title, value, level = 0, detail = {}) => ({ id: String(id), title, value, level, detail });
const procs = (d, key) =>
  [...(d.procs || [])].sort((a, b) => b[key] - a[key]).slice(0, 300).map((p) =>
    it('p' + p.pid, p.name, key === 'cpu' ? p.cpu.toFixed(1) + '% CPU' : p.mem.toFixed(1) + '% RAM', key === 'cpu' ? p.cpu : p.mem * 4,
      { PID: p.pid, 'CPU %': p.cpu.toFixed(1), 'Memory %': p.mem.toFixed(1) }));
const conn = (c, i) => it('n' + i, `${c.proc || 'pid ' + c.pid} ${c.proto}`, c.state || '', c.la === '0.0.0.0' || c.la === '::' ? 80 : 0,
  { Protocol: c.proto, Local: `${c.la}:${c.lp}`, Remote: `${c.pa}:${c.pp}`, State: c.state, PID: c.pid });
const later = () => [];
const S = (id, title, items) => ({ id, title, items });

export const MODELS = [
  { id: 'processor', title: 'PROCESSOR', subs: [
    S('cores', 'Cores & Threads', (d) => (d.cpus || []).map((c, i) => it('c' + i, 'Core ' + i, P(c), c, { Load: P(c), Index: i }))),
    S('processes', 'Processes', (d) => procs(d, 'cpu')),
    S('gpu', 'GPU', (d) => (d.gpus || []).map((g, i) => it('g' + i, g.model, (g.vram || 0) + ' MB', 0, { Vendor: g.vendor, 'VRAM MB': g.vram, Bus: g.bus }))),
    S('thermals', 'Thermals & Fans', (d) => (d.temp ? [it('t0', 'CPU package', Math.round(d.temp) + ' °C', d.temp, { 'Temperature °C': d.temp })] : [])),
    S('startup', 'Startup & Services', later),
  ] },
  { id: 'memory', title: 'MEMORY', subs: [
    S('overview', 'RAM Overview', (d) => { const m = d.mem; if (!m) return [];
      return [it('used', 'Used', GB(m.used), (m.used / m.total) * 100), it('avail', 'Available', GB(m.available), 0),
        it('cache', 'Cached / buffers', GB(m.buffcache), 0), it('swap', 'Swap used', GB(m.swapused), m.swaptotal ? (m.swapused / m.swaptotal) * 100 : 0)]; }),
    S('slots', 'Memory Slots', (d) => (d.memLayout || []).map((s, i) => it('s' + i, 'Slot ' + i, s.size ? GB(s.size) : 'empty', 0, { Type: s.type, 'Clock MHz': s.clockSpeed, Maker: s.manufacturer }))),
    S('swapdev', 'Swap / Pagefile', (d) => (d.mem?.swaptotal ? [it('sw', 'Swap', GB(d.mem.swapused) + ' / ' + GB(d.mem.swaptotal), (d.mem.swapused / d.mem.swaptotal) * 100)] : [])),
    S('consumers', 'Top Consumers', (d) => procs(d, 'mem')),
    S('leaks', 'Leak Watch', later),
  ] },
  { id: 'storage', title: 'STORAGE', subs: [
    S('disks', 'Physical Disks', (d) => (d.disks || []).map((x, i) => it('d' + i, x.name || 'Disk ' + i, GB(x.size), 0, { Type: x.type, Interface: x.interfaceType, Vendor: x.vendor, Size: GB(x.size) }))),
    S('volumes', 'Volumes', (d) => (d.fs || []).map((v, i) => it('v' + i, v.mount, P(v.use), v.use, { Filesystem: v.type, Size: GB(v.size), Used: GB(v.used), 'Use %': P(v.use) }))),
    S('largest', 'Largest Files', later), S('cleanup', 'Cleanup Candidates', later), S('dupes', 'Duplicates', later), S('usb', 'Removable & USB', later),
  ] },
  { id: 'network', title: 'NETWORK', subs: [
    S('adapters', 'Adapters', (d) => (d.ifaces || []).map((n, i) => it('a' + i, n.iface, n.ip4 || '-', 0, { IPv4: n.ip4, Type: n.type, 'Speed Mbit': n.speed, State: n.operstate }))),
    S('connections', 'Connections', (d) => (d.conns || []).map(conn)),
    S('listening', 'Listening Ports', (d) => (d.conns || []).map(conn).filter((c) => c.detail.State === 'LISTEN')),
    S('wifi', 'Wi-Fi', later), S('latency', 'Latency & DNS', later), S('firewall', 'Firewall', later),
  ] },
];
