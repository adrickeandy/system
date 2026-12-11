import test from 'node:test';
import assert from 'node:assert/strict';
import { createTree } from '../renderer/src/tree.mjs';

const S = {
  fast: { cpu: { pct: 10, cores: [1, 2, 3, 4], cur: [1000, 1000, 1000, 1000], avgMhz: 1000 }, mem: { total: 1e10, used: 5e9, free: 1e9, available: 4e9, cached: 1e9, buffers: 1e8, swapTotal: 1e9, swapUsed: 1e8 }, net: [{ iface: 'eth0', rx: 1000, tx: 500, up: true }], io: { r: 100, w: 50 } },
  med: { temp: { main: 50, cores: [50, 51] }, battery: { hasBattery: true, percent: 50, isCharging: false }, gpu: [{ model: 'GPU', utilizationGpu: 5, vram: 4096 }],
    procs: [{ pid: 10, parentPid: 1, name: 'x', cpu: 1, mem: 1, memRss: 1000, memVsz: 2000, priority: 20, state: 'S', user: 'u', started: 't', path: '/x', command: 'x', params: '' }],
    conns: [{ protocol: 'tcp', localAddress: '0.0.0.0', localPort: 80, peerAddress: '1.1.1.1', peerPort: 5, state: 'LISTEN', pid: 10, process: 'x' }] },
  slow: { fs: [{ fs: '/dev/sda1', mount: '/', size: 1e11, used: 5e10, available: 5e10, use: 50, type: 'ext4', rw: true }], wifi: [{ ssid: 'x', signalLevel: -50 }] },
  set: { privacy: true, control: false, theme: '#39ff7a', miniLayout: 'rings' }
};
const SNAP = {
  cpuInfo: { brand: 'CPU', cores: 4, physicalCores: 2, cache: { l1d: 1, l2: 2, l3: 3 }, flags: 'a b c' }, memLayout: [{ size: 8e9, type: 'DDR4', clockSpeed: 3200 }, { size: 0 }],
  diskLayout: [{ name: 'Disk', device: '/dev/sda', type: 'SSD', size: 1e11, interfaceType: 'SATA' }],
  blockDevices: [{ name: 'sda1', type: 'part', fsType: 'ext4', size: 1e10, mount: '/' }, { name: 'sdb1', type: 'part', removable: true, mount: '/mnt/u', size: 1e9 }],
  ifaces: [{ iface: 'eth0', ip4: '1.2.3.4', mac: 'aa' }], gateway: '1.1.1.1', dns: { servers: ['1.1.1.1'] }, osInfo: { os: { distro: 'X' }, bios: {}, board: {}, system: {}, users: [], time: { uptime: 5 } },
  devices: { displays: [{ model: 'm', resolutionX: 1, resolutionY: 2 }], usb: [{ name: 'u' }], bluetooth: [], audio: [], printer: [] }, services: [{ name: 'ssh', running: true, startmode: 'auto', pids: [1] }],
  startup: [{ name: 'a', command: 'b', source: 'c' }], smart: { passed: true, attrs: [{ id: 5, name: 'Realloc', value: 100, worst: 100, thresh: 10, raw: '0' }] },
  procDetail: { threads: [{ id: 1, name: 't', state: 'S' }], files: [{ path: '/f' }], modules: [{ path: '/m' }] }, wifiNets: [{ ssid: 'n', signalLevel: -40, channel: 6, security: ['WPA2'] }],
  firewall: { text: 'ok' }, history: { values: [1, 2, 3, 4] }, procIO: { rows: [{ pid: 10, name: 'x', r: 1, w: 2 }], note: '' }, swapUsers: { rows: [{ pid: 10, name: 'x', bytes: 5 }] },
  fans: { rows: [{ id: 'h/fan1', label: 'fan 1', rpm: 900, pwm: 100, pwmPath: '/sys/class/hwmon/hwmon1/pwm1' }] }, fwRules: { rows: [{ name: 'r', enabled: 'Yes', action: 'Allow', dir: 'In' }] },
  svcDetail: { props: { Description: 'd', ActiveState: 'active' }, log: ['line'], note: '' }, actionLog: [{ id: 1, ts: 1, action: 'proc.kill', args: {}, ok: true, message: 'm', undo: { id: 'proc.resume', args: {} } }]
};
const X = {
  S: () => S, hist: () => [1, 2, 3], pidHist: () => ({ cpu: [1], mem: [1] }), snap: n => SNAP[n], leaks: () => [{ pid: 10, name: 'x', growth: 5, perHour: 9 }], alerts: () => [{ ts: 1, key: 'k', msg: 'm' }],
  scan: k => ({ data: k === 'folder' ? [{ name: 'a', path: '/a', size: 5, isDir: true }, { name: 'b', path: '/b', size: 2, isDir: false }] : k === 'largest' ? [{ name: 'f', path: '/f', size: 3, mtime: 0 }] : [{ size: 5, files: ['/a', '/b'] }], progress: '' }),
  preview: () => ({ count: 1, bytes: 5, sample: [{ path: '/t', size: 5 }], note: '' }), lat: () => ({ hist: [1], last: { host: 'h', ms: 3 } }), home: () => '/home/u',
  refresh() {}, smartHist: () => [1, 2], exportReport() {}, rdns() {}, checkUpdates() {}, clearData() {},
  cancelScan() {}, rescan() {}, act() {}, reveal() {}, undo() {}, setSetting() {}, ping() {}, dnsTest() {}
};

test('every frame in the tree builds without throwing (depth <= 8)', () => {
  const tree = createTree(X), seen = new Set(); let n = 0, maxDepth = 0;
  const q = [...tree.models.map(m => [m.go(), 1]), ...tree.docks.map(d => [d.go(), 1])];
  while (q.length) {
    const [f, depth] = q.shift(); assert.ok(f && typeof f.build === 'function' && f.title, 'frame shape'); maxDepth = Math.max(maxDepth, depth);
    const key = depth + f.title; if (seen.has(key) || depth > 8 || n > 600) continue; seen.add(key); n++;
    const blocks = f.build(); assert.ok(Array.isArray(blocks), 'build returns array: ' + f.title);
    for (const b of blocks) {
      assert.ok(['kv', 'list', 'table', 'graph', 'ring', 'btns', 'note', 'treemap', 'form', 'bars'].includes(b.t), 'block type ' + b.t + ' in ' + f.title);
      if (b.t === 'list') b.items.forEach(i => { if (i.go) q.push([i.go(), depth + 1]); });
      if (b.t === 'table' && b.go) b.rows.slice(0, 3).forEach(r => { const x = b.go(r); if (x) q.push([x, depth + 1]); });
      if (b.t === 'table') b.rows.slice(0, 2).forEach(r => b.cols.forEach(c => { c.v(r); c.s(r); }));
      if (b.t === 'treemap') b.items.forEach(i => { if (i.go) q.push([i.go(), depth + 1]); });
      if (b.t === 'graph') b.series.forEach(s => s.get());
    }
  }
  assert.ok(n > 75, 'visited ' + n + ' frames'); assert.ok(maxDepth >= 5, 'deepest level reached: ' + maxDepth);
});

test('level-1 model frames expose hotspots for every subsystem', () => {
  const tree = createTree(X);
  tree.models.forEach((m, i) => { const f = m.go(), l = f.build().find(b => b.t === 'list'); assert.equal(f.model, i); assert.ok(l.items.length >= 5); l.items.forEach(it => assert.ok(Array.isArray(it.hot) && it.hot.length === 3 && it.go, it.title)); });
});
test('search finds sections, processes and volumes', () => {
  const t = createTree(X);
  assert.ok(t.search('fans').some(r => r.kind === 'section')); assert.ok(t.search('swapped').length === 1); assert.ok(t.search('processes').some(r => r.kind === 'section')); assert.ok(t.search('x').some(r => r.kind === 'process'));
  assert.ok(t.search('/').some(r => r.kind === 'volume')); const p = t.search('processes')[0].path(); assert.equal(p.length, 2);
});
test('privacy mode hides serials and command lines', () => {
  const t = createTree(X), blocks = t.frames.procF(10).build(), kvb = blocks.find(b => b.t === 'kv');
  assert.equal(kvb.rows.find(r => r[0] === 'Command line')[1], '••••••');
});

test('settings frame covers units, alerts, history and control options', () => {
  const t = createTree(X), f = t.docks.find(d => d.id === 'settings').go(), labels = f.build().filter(b => b.t === 'form').flatMap(b => b.items.map(i => i.label)).join('|');
  for (const need of ['Plain 2D mode', 'Temperature unit', 'Save history to disk', 'CPU load alert', 'Experimental fan control', 'Privacy mode', 'Run at startup']) assert.ok(labels.includes(need), need);
});
test('timeline frames offer every zoom range and plain-mode root lists all systems', () => {
  const t = createTree(X), f = t.models[1].go().build().find(b => b.t === 'list').items[0].go(), btnBlock = f.build().find(b => b.t === 'btns');
  assert.deepEqual(btnBlock.items.map(b => b.l.replace(' ●', '')), ['1M', '10M', '1H', '6H', '24H', '7D', '30D']);
  const root = t.root().build().filter(b => b.t === 'list'); assert.equal(root[0].items.length, 4); assert.equal(root[1].items.length, 6);
});
