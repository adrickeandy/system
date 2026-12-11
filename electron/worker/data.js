'use strict';
// Data worker: runs in an Electron utilityProcess (or a plain Node fork for tests).
// Polls systeminformation in tiers, answers snapshot requests and runs cancellable folder scans.
const si = require('systeminformation');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const dns = require('dns');
const { execFile } = require('child_process');
const { createAlerts } = require('./alerts');
const { History } = require('./history');

const port = process.parentPort || { on: (e, f) => process.on(e, m => f({ data: m })), postMessage: m => process.send && process.send(m) };
const DEBUG = !!process.env.HOLO_DEBUG;
const dbg = (...a) => { if (DEBUG) process.stderr.write('[worker] ' + a.join(' ') + '\n'); };
const send = m => { try { port.postMessage(m); } catch (e) { dbg('postMessage failed', e.message); } };
const P = process.platform;
const num = v => (typeof v === 'number' && isFinite(v) ? v : 0);

/* ---------------- polling tiers ---------------- */
let poll = 1;
const ivFor = m => ({ full: [1000 * poll, Math.max(3000, 3000 * poll), 30000], mini: [2000 * poll, 5000, 60000], hidden: [5000, 15000, 120000] })[m];
let mode = 'full', need = new Set(), timers = [null, null, null], running = true;
const hist = new History();
let histFile = null;
const alerts = createAlerts(a => send({ t: 'alert', ...a }));
const slim = p => ({ pid: p.pid, parentPid: p.parentPid, name: p.name, cpu: num(p.cpu), mem: num(p.mem), memRss: num(p.memRss), memVsz: num(p.memVsz),
  priority: p.priority, state: p.state, user: p.user, started: p.started, path: p.path, command: p.command, params: p.params });

async function fast() {
  const [load, speed, mem, net, io] = await Promise.all([
    si.currentLoad(), si.cpuCurrentSpeed().catch(() => ({ avg: 0, cores: [] })), si.mem(),
    si.networkStats('*').catch(() => []), si.fsStats().catch(() => null)]);
  const avail = mem.available != null ? mem.available : mem.free;
  const d = {
    cpu: { pct: num(load.currentLoad), cores: (load.cpus || []).map(c => num(c.load)), avgMhz: num(speed.avg) * 1000, cur: (speed.cores || []).map(x => num(x) * 1000) },
    mem: { total: mem.total, used: mem.total - avail, free: mem.free, available: avail, cached: num(mem.cached), buffers: num(mem.buffers), swapTotal: num(mem.swaptotal), swapUsed: num(mem.swapused) },
    net: (Array.isArray(net) ? net : [net]).filter(Boolean).map(n => ({ iface: n.iface, rx: num(n.rx_sec), tx: num(n.tx_sec), rxErr: num(n.rx_errors), txErr: num(n.tx_errors), rxDrop: num(n.rx_dropped), txDrop: num(n.tx_dropped), up: n.operstate === 'up' })),
    io: { r: io ? num(io.rx_sec) : 0, w: io ? num(io.wx_sec) : 0 }   // bytes per second (not available on every OS)
  };
  alerts.fast(d);
  const ts = Date.now();
  hist.add('cpu', ts, d.cpu.pct); hist.add('mem', ts, d.mem.total ? d.mem.used / d.mem.total * 100 : 0);
  hist.add('swap', ts, d.mem.swapTotal ? d.mem.swapUsed / d.mem.swapTotal * 100 : 0);
  hist.add('rx', ts, d.net.reduce((a, n) => a + n.rx, 0)); hist.add('tx', ts, d.net.reduce((a, n) => a + n.tx, 0));
  hist.add('ior', ts, d.io.r); hist.add('iow', ts, d.io.w);
  send({ t: 'tick', tier: 'fast', d });
}
async function medium() {
  dbg('medium tick, need=', [...need].join(','));
  const out = {}, jobs = [];
  jobs.push(si.cpuTemperature().then(t => { out.temp = t; }).catch(() => {}));
  jobs.push(si.battery().then(b => { out.battery = b; }).catch(() => {}));
  if (need.has('gpu')) jobs.push(si.graphics().then(g => { out.gpu = g.controllers; }).catch(() => {}));
  if (need.has('procs')) jobs.push(si.processes().then(p => { out.procs = p.list.map(slim); }).catch(e => dbg('processes failed', e.message)));
  if (need.has('conns')) jobs.push(si.networkConnections().then(c => { out.conns = c.map(x => ({ protocol: x.protocol, localAddress: x.localAddress, localPort: x.localPort, peerAddress: x.peerAddress, peerPort: x.peerPort, state: x.state, pid: x.pid, process: x.process })); }).catch(() => {}));
  await Promise.all(jobs);
  alerts.medium(out);
  if (out.temp && out.temp.main != null) hist.add('temp', Date.now(), out.temp.main);
  if (out.conns) alerts.listen(out.conns);
  send({ t: 'tick', tier: 'medium', d: out });
}
async function slow() {
  const out = {};
  await Promise.all([
    si.fsSize().then(f => { out.fs = f; }).catch(() => {}),
    si.graphics().then(g => { out.gpu = g.controllers; }).catch(() => {}),
    si.wifiConnections().then(w => { out.wifi = w; }).catch(() => {})]);
  alerts.slow(out);
  send({ t: 'tick', tier: 'slow', d: out });
}
const TIERS = [fast, medium, slow];
function loop(i) {
  clearTimeout(timers[i]);
  if (!running || mode === 'paused') return;
  Promise.resolve().then(TIERS[i]).catch(() => {}).then(() => { timers[i] = setTimeout(() => loop(i), ivFor(mode)[i]); });
}
function restart() { [0, 1, 2].forEach(i => { clearTimeout(timers[i]); loop(i); }); }

/* ---------------- snapshots ---------------- */
const run = (cmd, args, ms = 15000) => new Promise(res => execFile(cmd, args, { timeout: ms, windowsHide: true, maxBuffer: 8 << 20 }, (e, so, se) => res({ e, so: String(so || ''), se: String(se || '') })));
const ps = script => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]);
const jarr = s => { try { const j = JSON.parse(s); return Array.isArray(j) ? j : j ? [j] : []; } catch { return []; } };

const SNAP = {
  cpuInfo: async () => { const [c, ca, f] = await Promise.all([si.cpu(), si.cpuCache(), si.cpuFlags().catch(() => '')]); return { ...c, cache: ca, flags: f }; },
  memLayout: () => si.memLayout(),
  diskLayout: () => si.diskLayout(),
  blockDevices: () => si.blockDevices(),
  ifaces: async () => { const r = await si.networkInterfaces(); return Array.isArray(r) ? r : [r]; },
  gateway: () => si.networkGatewayDefault(),
  dns: async () => ({ servers: dns.getServers() }),
  osInfo: async () => { const [o, b, bd, s, u, t] = await Promise.all([si.osInfo(), si.bios(), si.baseboard(), si.system(), si.users(), Promise.resolve(si.time())]); return { os: o, bios: b, board: bd, system: s, users: u, time: t }; },
  devices: async () => { const [usb, bt, audio, printer, g] = await Promise.all([si.usb().catch(() => []), si.bluetoothDevices().catch(() => []), si.audio().catch(() => []), si.printer().catch(() => []), si.graphics().catch(() => ({ displays: [] }))]); return { usb, bluetooth: bt, audio, printer, displays: g.displays || [] }; },
  wifiNets: () => si.wifiNetworks(),
  services: async () => (await si.services('*')).map(s => ({ name: s.name, running: s.running, startmode: s.startmode, pids: s.pids, cpu: num(s.cpu), mem: num(s.mem) })),
  latency: async a => { if (!/^[A-Za-z0-9.:-]{1,253}$/.test(a.host || '')) throw new Error('invalid host'); const ms = await si.inetLatency(a.host); return { host: a.host, ms: ms == null ? -1 : ms }; },
  firewall: async () => {
    if (P === 'win32') { const r = await run('netsh', ['advfirewall', 'show', 'allprofiles', 'state']); return { text: r.so.trim() || r.se.trim() || 'unavailable' }; }
    if (P === 'darwin') { const r = await run('/usr/libexec/ApplicationFirewall/socketfilterfw', ['--getglobalstate']); return { text: r.so.trim() || 'unavailable' }; }
    for (const [c, a] of [['ufw', ['status']], ['firewall-cmd', ['--state']]]) { const r = await run(c, a, 5000); if (!r.e || r.so) return { text: (c + ': ' + (r.so || r.se)).trim() }; }
    return { text: 'No ufw or firewalld status available (may need administrator rights).' };
  },
  startup: async () => {
    const out = [];
    if (P === 'linux') {
      for (const dir of [path.join(os.homedir(), '.config', 'autostart'), '/etc/xdg/autostart']) {
        let f = []; try { f = await fsp.readdir(dir); } catch { continue; }
        for (const n of f.filter(x => x.endsWith('.desktop'))) {
          const t = await fsp.readFile(path.join(dir, n), 'utf8').catch(() => '');
          const g = k => (t.match(new RegExp('^' + k + '=(.*)$', 'm')) || [])[1];
          if (g('Hidden') === 'true') continue;
          out.push({ name: g('Name') || n, command: g('Exec') || '', source: dir.includes('/etc') ? 'system autostart' : 'user autostart' });
        }
      }
    } else if (P === 'win32') {
      const r = await ps('Get-CimInstance Win32_StartupCommand | Select-Object Name,Command,Location | ConvertTo-Json -Compress');
      jarr(r.so).forEach(x => out.push({ name: x.Name, command: x.Command, source: x.Location }));
    } else {
      for (const dir of [path.join(os.homedir(), 'Library', 'LaunchAgents'), '/Library/LaunchAgents']) {
        let f = []; try { f = await fsp.readdir(dir); } catch { continue; }
        f.forEach(n => out.push({ name: n.replace(/\.plist$/, ''), command: path.join(dir, n), source: 'LaunchAgent' }));
      }
    }
    return out;
  },
  smart: a => new Promise(res => {
    if (!/^[A-Za-z0-9_\/\\.:-]{3,60}$/.test(a.device || '')) return res({ error: 'invalid device path' });
    execFile('smartctl', ['--json', '-a', a.device], { timeout: 20000, windowsHide: true, maxBuffer: 8 << 20 }, (e, so) => {
      if (!so) return res({ error: e && e.code === 'ENOENT' ? 'smartctl not found. Install smartmontools to read SMART health.' : 'smartctl returned no data (administrator/root rights may be required).' });
      try {
        const j = JSON.parse(so);
        res({ passed: j.smart_status ? j.smart_status.passed : undefined, temp: j.temperature ? j.temperature.current : undefined, hours: j.power_on_time ? j.power_on_time.hours : undefined, model: j.model_name,
          attrs: ((j.ata_smart_attributes || {}).table || []).map(x => ({ id: x.id, name: x.name, value: x.value, worst: x.worst, thresh: x.thresh, raw: x.raw ? x.raw.string : '', failed: !!x.when_failed })),
          nvme: j.nvme_smart_health_information_log || null });
      } catch { res({ error: 'could not parse smartctl output' }); }
    });
  }),
  procDetail: async a => {
    const pid = a.pid;
    if (!Number.isInteger(pid) || pid < 1) throw new Error('invalid pid');
    if (P === 'linux') {
      const base = '/proc/' + pid;
      const tasks = await fsp.readdir(base + '/task').catch(() => []);
      const threads = await Promise.all(tasks.slice(0, 300).map(async t => { const s = await fsp.readFile(`${base}/task/${t}/stat`, 'utf8').catch(() => ''); const m = s.match(/^\d+ \((.*)\) (\S)/); return { id: +t, name: m ? m[1] : '', state: m ? m[2] : '' }; }));
      const fds = await fsp.readdir(base + '/fd').catch(() => []);
      const files = (await Promise.all(fds.slice(0, 250).map(f => fsp.readlink(base + '/fd/' + f).catch(() => null)))).filter(Boolean).map(p => ({ path: p }));
      const maps = await fsp.readFile(base + '/maps', 'utf8').catch(() => '');
      const modules = [...new Set(maps.split('\n').map(l => (l.match(/\s(\/\S.*)$/) || [])[1]).filter(Boolean))].slice(0, 300).map(p => ({ path: p }));
      return { threads, files, modules, note: files.length || threads.length ? '' : 'No access to this process (it belongs to another user).' };
    }
    if (P === 'win32') {
      const t = jarr((await ps(`Get-Process -Id ${pid} | Select-Object -ExpandProperty Threads | Select-Object Id,ThreadState | ConvertTo-Json -Compress`)).so).map(x => ({ id: x.Id, name: '', state: String(x.ThreadState) }));
      const m = jarr((await ps(`(Get-Process -Id ${pid}).Modules | Select-Object ModuleName,FileName | ConvertTo-Json -Compress`)).so).map(x => ({ path: x.FileName }));
      return { threads: t, files: [], modules: m, note: 'Open-file handles are not available on Windows without extra tools.' };
    }
    const r = await run('lsof', ['-p', String(pid), '-Fn']);
    const files = r.so.split('\n').filter(l => l.startsWith('n')).map(l => ({ path: l.slice(1) }));
    return { threads: [], files, modules: [], note: 'Thread list is not available on macOS in this version.' };
  }
};

/* ---- extra snapshots: history, per-process disk I/O, swap users, service detail, fans, firewall rules, startup items ---- */
let ioPrev = new Map(), ioTs = 0;
const SVC = /^[A-Za-z0-9_.@-]{1,80}$/;
Object.assign(SNAP, {
  history: async a => hist.get(String(a.metric), Math.max(30, Math.min(2592000, +a.range || 3600))),
  procIO: async () => {
    if (P === 'linux') {
      const now = Date.now(), dirs = (await fsp.readdir('/proc')).filter(d => /^\d+$/.test(d)), cur = new Map();
      await Promise.all(dirs.map(async d => {
        try {
          const t = await fsp.readFile(`/proc/${d}/io`, 'utf8'), name = (await fsp.readFile(`/proc/${d}/comm`, 'utf8')).trim();
          cur.set(+d, { r: +(t.match(/read_bytes: (\d+)/) || [])[1] || 0, w: +(t.match(/write_bytes: (\d+)/) || [])[1] || 0, name });
        } catch {}
      }));
      const dt = (now - ioTs) / 1000, rows = [];
      if (ioTs && dt > 0) for (const [pid, c] of cur) { const p = ioPrev.get(pid); if (p) rows.push({ pid, name: c.name, r: Math.max(0, (c.r - p.r) / dt), w: Math.max(0, (c.w - p.w) / dt) }); }
      ioPrev = cur; ioTs = now;
      return { rows: rows.sort((a, b) => b.r + b.w - a.r - a.w).slice(0, 120), note: rows.length ? '' : 'Collecting the first samples… Processes of other users need root.' };
    }
    if (P === 'win32') {
      const r = await ps('Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object {$_.IDProcess -gt 0} | Select-Object IDProcess,Name,IOReadBytesPersec,IOWriteBytesPersec | ConvertTo-Json -Compress');
      return { rows: jarr(r.so).map(x => ({ pid: x.IDProcess, name: x.Name, r: num(x.IOReadBytesPersec), w: num(x.IOWriteBytesPersec) })).sort((a, b) => b.r + b.w - a.r - a.w).slice(0, 120), note: '' };
    }
    return { rows: [], note: 'Per-process disk I/O needs root-level tracing on macOS and is not available.' };
  },
  swapUsers: async () => {
    if (P !== 'linux') return { rows: [], note: 'Per-process swap usage is only available on Linux.' };
    const dirs = (await fsp.readdir('/proc')).filter(d => /^\d+$/.test(d)), rows = [];
    await Promise.all(dirs.map(async d => {
      try { const t = await fsp.readFile(`/proc/${d}/status`, 'utf8'), kb = +(t.match(/VmSwap:\s+(\d+)/) || [])[1] || 0; if (kb) rows.push({ pid: +d, name: (t.match(/Name:\s+(.*)/) || [])[1] || '?', bytes: kb * 1024 }); } catch {}
    }));
    return { rows: rows.sort((a, b) => b.bytes - a.bytes).slice(0, 100), note: '' };
  },
  svcDetail: async a => {
    if (!SVC.test(a.name || '')) throw new Error('invalid service name');
    if (P === 'linux') {
      const r = await run('systemctl', ['show', a.name, '-p', 'Description,ActiveState,SubState,ActiveEnterTimestamp,Requires,After,WantedBy,FragmentPath'], 8000);
      const props = {}; r.so.split('\n').forEach(l => { const i = l.indexOf('='); if (i > 0 && l.slice(i + 1)) props[l.slice(0, i)] = l.slice(i + 1); });
      const j = await run('journalctl', ['-u', a.name, '-n', '15', '--no-pager', '-o', 'cat'], 8000);
      return { props, log: j.so.split('\n').filter(Boolean), note: j.so ? '' : 'Recent log lines need access to the system journal.' };
    }
    if (P === 'win32') {
      const r = await ps(`Get-Service -Name '${a.name}' | Select-Object Name,DisplayName,Status,StartType,@{n='Requires';e={($_.ServicesDependedOn).Name -join ', '}},@{n='Dependents';e={($_.DependentServices).Name -join ', '}} | ConvertTo-Json -Compress`);
      const x = jarr(r.so)[0] || {}; return { props: { Description: x.DisplayName, ActiveState: String(x.Status), StartType: String(x.StartType), Requires: x.Requires, Dependents: x.Dependents }, log: [], note: 'Log lines are not shown on Windows.' };
    }
    return { props: {}, log: [], note: 'Service details are not available on macOS in this version.' };
  },
  fans: async () => {
    if (P !== 'linux') return { rows: [], note: 'Fan speeds are only available on Linux (lm-sensors / hwmon).' };
    const rows = [], base = '/sys/class/hwmon';
    for (const h of await fsp.readdir(base).catch(() => [])) {
      const hn = (await fsp.readFile(`${base}/${h}/name`, 'utf8').catch(() => h)).trim();
      for (const f of (await fsp.readdir(`${base}/${h}`).catch(() => [])).filter(x => /^fan\d+_input$/.test(x))) {
        const idx = f.match(/\d+/)[0], rpm = +(await fsp.readFile(`${base}/${h}/${f}`, 'utf8').catch(() => '0'));
        const pwm = `${base}/${h}/pwm${idx}`, pv = await fsp.readFile(pwm, 'utf8').catch(() => null);
        rows.push({ id: h + '/fan' + idx, label: `${hn} fan ${idx}`, rpm, pwm: pv == null ? null : +pv, pwmPath: pv == null ? null : pwm });
      }
    }
    return { rows, note: rows.length ? '' : 'No fan sensors found. Install lm-sensors and run sensors-detect; many laptops do not expose fans.' };
  },
  fwRules: async () => {
    if (P === 'win32') {
      const r = await run('netsh', ['advfirewall', 'firewall', 'show', 'rule', 'name=all'], 25000), rows = []; let cur = null;
      for (const l of r.so.split(/\r?\n/)) { const m = l.match(/^([A-Za-z ]+):\s+(.*)$/); if (!m) continue; if (m[1] === 'Rule Name') { cur = { name: m[2], enabled: '', action: '', dir: '' }; rows.push(cur); } else if (cur) { if (m[1] === 'Enabled') cur.enabled = m[2]; if (m[1] === 'Action') cur.action = m[2]; if (m[1] === 'Direction') cur.dir = m[2]; } }
      return { rows: rows.slice(0, 500), note: rows.length ? '' : 'Could not read firewall rules (administrator rights may be required).' };
    }
    if (P === 'linux') {
      const r = await run('ufw', ['status', 'numbered'], 8000);
      const rows = r.so.split('\n').filter(l => /^\[\s*\d+\]/.test(l)).map(l => ({ name: l.replace(/^\[\s*\d+\]\s*/, ''), enabled: 'Yes', action: /DENY|REJECT/.test(l) ? 'Block' : 'Allow', dir: /OUT/.test(l) ? 'Out' : 'In' }));
      return { rows, note: rows.length ? '' : 'No ufw rules available (ufw missing, inactive, or root needed).' };
    }
    return { rows: [], note: 'Firewall rule listing is not available on macOS in this version.' };
  },
  startup: async () => {
    const out = [];
    if (P === 'linux') {
      const m = new Map();
      for (const [dir, src] of [['/etc/xdg/autostart', 'system autostart'], [path.join(os.homedir(), '.config', 'autostart'), 'user autostart']]) {
        let f = []; try { f = await fsp.readdir(dir); } catch { continue; }
        for (const n of f.filter(x => x.endsWith('.desktop'))) {
          const t = await fsp.readFile(path.join(dir, n), 'utf8').catch(() => ''), g = k => (t.match(new RegExp('^' + k + '=(.*)$', 'm')) || [])[1];
          m.set(n, { id: n, name: g('Name') || (m.get(n) || {}).name || n, command: g('Exec') || (m.get(n) || {}).command || '', source: src, enabled: g('Hidden') !== 'true' });
        }
      }
      out.push(...m.values());
    } else if (P === 'win32') {
      const r = await ps('Get-CimInstance Win32_StartupCommand | Select-Object Name,Command,Location | ConvertTo-Json -Compress');
      jarr(r.so).forEach(x => out.push({ id: x.Name, name: x.Name, command: x.Command, source: x.Location }));
    } else {
      for (const dir of [path.join(os.homedir(), 'Library', 'LaunchAgents'), '/Library/LaunchAgents']) {
        let f = []; try { f = await fsp.readdir(dir); } catch { continue; }
        f.filter(n => n.endsWith('.plist')).forEach(n => out.push({ id: path.join(dir, n), name: n.replace(/\.plist$/, ''), command: path.join(dir, n), source: 'LaunchAgent' }));
      }
    }
    return out;
  }
});
const DEFAULTS = { history: { values: [] }, procIO: { rows: [], note: 'unavailable' }, swapUsers: { rows: [], note: 'unavailable' }, fans: { rows: [], note: 'unavailable' }, fwRules: { rows: [], note: 'unavailable' }, svcDetail: { props: {}, log: [], note: 'unavailable' }, cpuInfo: {}, osInfo: { os: {}, bios: {}, board: {}, system: {}, users: [], time: {} }, devices: { usb: [], bluetooth: [], audio: [], printer: [], displays: [] }, dns: { servers: [] }, gateway: '' };
const ERR_OBJ = new Set(['smart', 'procDetail', 'firewall', 'latency']);

async function handleReq(m) {
  const fn = SNAP[m.name];
  if (!fn) return send({ t: 'res', id: m.id, error: 'unknown snapshot' });
  try { send({ t: 'res', id: m.id, data: await fn(m.args || {}) }); }
  catch (e) {
    if (ERR_OBJ.has(m.name)) send({ t: 'res', id: m.id, data: { error: String(e.message || e) } });
    else send({ t: 'res', id: m.id, data: m.name in DEFAULTS ? DEFAULTS[m.name] : [] });
  }
}

/* ---------------- scans (folder sizes, largest files, duplicates) ---------------- */
const cancelled = new Set();
const SKIP = new Set(P === 'win32' ? [] : ['/proc', '/sys', '/dev', '/run']);
async function* walk(root, id, t0, maxMs, maxN) {
  const st = [root]; let n = 0;
  while (st.length) {
    if (cancelled.has(id) || Date.now() - t0 > maxMs || n > maxN) return;
    const d = st.pop();
    let ents = []; try { ents = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      n++; const f = path.join(d, e.name);
      if (e.isSymbolicLink() || SKIP.has(f)) continue;
      if (e.isDirectory()) st.push(f); else yield f;
    }
  }
}
async function dirSize(p, id, t0) {
  let size = 0, approx = false;
  for await (const f of walk(p, id, t0, 25000, 300000)) { try { size += (await fsp.lstat(f)).size; } catch {} }
  if (Date.now() - t0 > 25000) approx = true;
  return { size, approx };
}
async function folderScan(id, root) {
  const kids = await fsp.readdir(root, { withFileTypes: true }); const out = []; const t0 = Date.now(); let n = 0;
  for (const k of kids) {
    if (cancelled.has(id)) break;
    const p = path.join(root, k.name);
    if (k.isSymbolicLink() || SKIP.has(p)) continue;
    if (k.isDirectory()) { const r = await dirSize(p, id, t0); out.push({ name: k.name, path: p, size: r.size, isDir: true, approx: r.approx }); }
    else { const s = await fsp.lstat(p).catch(() => null); if (s) out.push({ name: k.name, path: p, size: s.size, isDir: false }); }
    if (++n % 4 === 0) send({ t: 'scanprog', id, msg: `${n} / ${kids.length} entries` });
  }
  return out.sort((a, b) => b.size - a.size);
}
async function largestScan(id, root) {
  let top = [], n = 0; const t0 = Date.now();
  for await (const f of walk(root, id, t0, 30000, 400000)) {
    try { const s = await fsp.lstat(f); top.push({ name: path.basename(f), path: f, size: s.size, mtime: s.mtimeMs }); } catch { continue; }
    if (top.length > 400) top = top.sort((a, b) => b.size - a.size).slice(0, 60);
    if (++n % 3000 === 0) send({ t: 'scanprog', id, msg: `${n} files checked` });
  }
  return top.sort((a, b) => b.size - a.size).slice(0, 60);
}
async function dupScan(id, root) {
  const by = new Map(); let n = 0; const t0 = Date.now();
  for await (const f of walk(root, id, t0, 30000, 200000)) {
    try { const s = await fsp.lstat(f); if (s.size >= 1048576) { (by.get(s.size) || by.set(s.size, []).get(s.size)).push(f); } } catch {}
    if (++n % 3000 === 0) send({ t: 'scanprog', id, msg: `${n} files indexed` });
  }
  const groups = [];
  for (const [size, files] of by) {
    if (files.length < 2 || cancelled.has(id)) continue;
    const h = new Map();
    for (const f of files.slice(0, 40)) {
      try {
        const fd = await fsp.open(f, 'r'); const b = Buffer.alloc(131072);
        const a = await fd.read(b, 0, 131072, 0); const c = crypto.createHash('sha1').update(b.subarray(0, a.bytesRead));
        if (size > 262144) { const z = await fd.read(b, 0, 131072, size - 131072); c.update(b.subarray(0, z.bytesRead)); }
        await fd.close(); const k = c.digest('hex'); (h.get(k) || h.set(k, []).get(k)).push(f);
      } catch {}
    }
    for (const g of h.values()) if (g.length > 1) groups.push({ size, files: g });
  }
  send({ t: 'scanprog', id, msg: 'finishing' });
  return groups.sort((a, b) => b.size * (b.files.length - 1) - a.size * (a.files.length - 1)).slice(0, 100);
}
const SCANS = { folder: folderScan, largest: largestScan, dupes: dupScan };

/* ---------------- messages ---------------- */
port.on('message', e => {
  const m = e.data || e;
  if (!m || typeof m !== 'object') return;
  if (m.cmd === 'mode' && (ivFor(m.mode) || m.mode === 'paused')) { mode = m.mode; restart(); }
  else if (m.cmd === 'init') { histFile = path.join(m.dir, 'history.json'); hist.load(histFile); }
  else if (m.cmd === 'cfg') {
    alerts.setCfg(m.cfg || {}); if (m.poll && m.poll !== poll) { poll = m.poll; restart(); }
    hist.keepCoarse = m.historyOn !== false; if (m.historyDays) hist.days = m.historyDays;
  }
  else if (m.cmd === 'save') { if (histFile && hist.keepCoarse) hist.save(histFile); send({ t: 'saved' }); }
  else if (m.cmd === 'histclear') { hist.clear(); if (histFile) { try { fs.unlinkSync(histFile); } catch {} } }
  else if (m.cmd === 'need') {
    dbg('need', JSON.stringify(m.topics));
    const nn = new Set((m.topics || []).filter(x => ['procs', 'conns', 'gpu'].includes(x)));
    const changed = [...nn].some(x => !need.has(x));
    need = nn;
    if (changed) loop(1);   // fetch newly requested data right away
  }
  else if (m.cmd === 'req') handleReq(m);
  else if (m.cmd === 'cancel') cancelled.add(m.id);
  else if (m.cmd === 'scan' && SCANS[m.kind]) {
    cancelled.delete(m.id);
    SCANS[m.kind](m.id, m.path).then(data => send({ t: 'scandone', id: m.id, kind: m.kind, data }), err => send({ t: 'scandone', id: m.id, kind: m.kind, error: String(err.message || err) }));
  } else if (m.cmd === 'stop') { running = false; if (histFile && hist.keepCoarse) hist.save(histFile); process.exit(0); }
});
restart();
setInterval(() => { if (histFile && hist.keepCoarse) hist.save(histFile); }, 300000).unref();
const smartCheck = () => si.diskLayout().then(d => alerts.smart(d)).catch(() => {});
setTimeout(smartCheck, 20000).unref(); setInterval(smartCheck, 1800000).unref();
send({ t: 'ready' });
