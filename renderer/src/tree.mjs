// The navigation tree. Pure data/logic: no DOM, no Three.js. Every node is a "frame" {title, build(), needs, st, ...}.
// build() returns blocks (kv, list, table, graph, ring, btns, note, treemap, form) that ui.js turns into HTML.
// X = context supplied by the app (live state, snapshots, scans, actions) so this file can be tested in plain Node.
import { B, P, HZ, DUR, TEMP } from './fmt.mjs';

export function createTree(X) {
  const S = () => X.S();
  const F = (title, build, o = {}) => { const f = { title, build: null, needs: [], st: {}, ...o }; f.build = () => build(f); return f; };
  const kv = r => ({ t: 'kv', rows: r.filter(x => x[1] !== undefined && x[1] !== null && x[1] !== '' && !String(x[1]).includes('undefined') && !String(x[1]).includes('NaN')) });
  const note = text => ({ t: 'note', text });
  const L = () => note('LOADING…');
  const priv = v => S().set && S().set.privacy ? '••••••' : v;
  const ring = (pct, label, sub, inv) => ({ t: 'ring', pct: +pct || 0, label, sub, inv });
  const graph = (series, max = 100, label = '') => ({ t: 'graph', series, max, label });
  const list = items => ({ t: 'list', items });
  const btns = items => ({ t: 'btns', items });
  const table = (cols, rows, go, key) => ({ t: 'table', cols, rows: rows || [], go, key });
  const arr = x => (Array.isArray(x) ? x : []);
  const fast = () => S().fast || {}, med = () => S().med || {}, slow = () => S().slow || {};
  const cpu = () => fast().cpu || { pct: 0, cores: [], cur: [] };
  const mem = () => fast().mem || {};
  const memPct = () => (mem().total ? mem().used / mem().total * 100 : 0);
  const swapPct = () => (mem().swapTotal ? mem().swapUsed / mem().swapTotal * 100 : 0);
  const procs = () => arr(med().procs), conns = () => arr(med().conns), gpus = () => arr(slow().gpu).length ? arr(slow().gpu) : arr(med().gpu);
  const snap = (n, a, ttl) => X.snap(n, a || {}, ttl);
  const vpath = v => (/^[A-Za-z]:$/.test(v.mount) ? v.mount + '\\' : v.mount);
  const h = k => X.hist(k);
  const mx = (...a) => Math.max(...a.flat(), 1);
  const RANGES = [['1m', 60], ['10m', 600], ['1h', 3600], ['6h', 21600], ['24h', 86400], ['7d', 604800], ['30d', 2592000]];
  // zoomable history: metrics = [[name, colour], ...]
  const timeline = (f, metrics, label, max) => {
    const r = f.st.range || '1h', sec = RANGES.find(x => x[0] === r)[1];
    const data = metrics.map(([m, c]) => { const d = snap('history', { metric: m, range: sec }, 4000); return { v: (d && d.values) || [], c }; });
    const any = data.some(d => d.v.length > 1);
    return [btns(RANGES.map(([k]) => ({ l: k.toUpperCase() + (k === r ? ' ●' : ''), act: () => { f.st.range = k; X.refresh(); } }))),
      graph(data.map(d => ({ get: () => d.v, color: d.c, full: true })), max || mx(data.map(d => d.v)) * 1.2, label + ' · LAST ' + r.toUpperCase() + (any ? '' : ' · collecting data…'))];
  };

  /* ================= PROCESSOR ================= */
  const coreF = i => F('CORE ' + i, () => [
    ring(cpu().cores[i], 'LOAD', HZ((cpu().cur || [])[i])),
    graph([{ get: () => h('core' + i), color: 'main' }], 100, 'LOAD %'),
    kv([['Frequency', HZ((cpu().cur || [])[i])], ['Temperature', (med().temp && med().temp.cores && med().temp.cores[i] != null) ? TEMP(med().temp.cores[i]) : undefined]])]);

  const coresF = () => F('CORES & THREADS', f => {
    const ci = snap('cpuInfo', {}, 3600000), c = cpu();
    return [ring(c.pct, 'CPU', HZ(c.avgMhz)),
      ...timeline(f, [['cpu', 'main']], 'TOTAL CPU LOAD %', 100),
      ci ? kv([['Processor', ((ci.manufacturer || '') + ' ' + (ci.brand || '')).trim()], ['Speed', ci.speed && ci.speed + ' GHz'], ['Max speed', ci.speedMax && ci.speedMax + ' GHz'],
        ['Sockets', ci.processors], ['Physical cores', ci.physicalCores], ['Logical cores', ci.cores],
        ['Cache L1d / L2 / L3', ci.cache ? [B(ci.cache.l1d), B(ci.cache.l2), B(ci.cache.l3)].join(' / ') : undefined], ['Virtualisation', ci.virtualization === undefined ? undefined : ci.virtualization ? 'yes' : 'no'], ['Flags', ci.flags ? String(ci.flags).split(' ').slice(0, 24).join(' ') + ' …' : undefined]]) : L(),
      list(arr(c.cores).map((l, i) => ({ title: 'CORE ' + i, sub: HZ((c.cur || [])[i]), pct: l, right: P(l), go: () => coreF(i) })))];
  });

  const procCols = [
    { l: 'PID', v: r => r.pid, s: r => r.pid }, { l: 'NAME', v: r => r.name, s: r => r.name }, { l: 'CPU', v: r => P(r.cpu, 1), s: r => r.cpu },
    { l: 'MEM', v: r => P(r.mem, 1), s: r => r.mem }, { l: 'RSS', v: r => B(r.memRss * 1024), s: r => r.memRss }, { l: 'USER', v: r => r.user, s: r => r.user }, { l: 'STATE', v: r => r.state, s: r => r.state }];
  const connCols = [
    { l: 'PROTO', v: r => r.protocol, s: r => r.protocol }, { l: 'LOCAL', v: r => r.localAddress + ':' + r.localPort, s: r => r.localAddress + ':' + r.localPort },
    { l: 'REMOTE', v: r => r.peerAddress ? r.peerAddress + ':' + r.peerPort : '', s: r => r.peerAddress }, { l: 'STATE', v: r => r.state, s: r => r.state },
    { l: 'PID', v: r => r.pid, s: r => r.pid }, { l: 'PROCESS', v: r => r.process, s: r => r.process }];

  const connF = c => F('CONNECTION', () => [kv([['Protocol', c.protocol], ['Local address', c.localAddress + ':' + c.localPort], ['Remote address', c.peerAddress ? c.peerAddress + ':' + c.peerPort : '—'], ['State', c.state], ['Process', c.process], ['PID', c.pid]]),
    c.pid > 0 ? list([{ title: 'OWNING PROCESS', sub: c.process + ' (PID ' + c.pid + ')', go: () => procF(c.pid) }]) : note('Owner process unknown (needs elevated rights on some systems).'),
    c.peerAddress ? btns([{ l: 'REVERSE DNS LOOKUP', act: () => X.rdns(c.peerAddress) }, { l: 'BLOCK THIS ADDRESS (CONTROL MODE)', danger: 1, act: () => X.act('net.block', { ip: c.peerAddress }) }]) : note('')]);
  const pConnF = pid => F('CONNECTIONS · PID ' + pid, () => [table(connCols, conns().filter(c => c.pid === pid), r => connF(r), (r, i) => r.protocol + r.localPort + r.peerAddress + i)], { needs: ['conns'] });
  const pDetF = (pid, kind) => F(kind.toUpperCase() + ' · PID ' + pid, () => {
    const d = snap('procDetail', { pid }, 5000);
    if (!d) return [L()];
    if (d.error) return [note(d.error)];
    const rows = arr(d[kind]);
    const cols = kind === 'threads' ? [{ l: 'THREAD ID', v: r => r.id, s: r => r.id }, { l: 'NAME', v: r => r.name, s: r => r.name }, { l: 'STATE', v: r => r.state, s: r => r.state }] : [{ l: 'PATH', v: r => r.path, s: r => r.path }];
    return [rows.length ? table(cols, rows, null, (r, i) => i) : note(d.note || 'NOTHING TO SHOW'), d.note && rows.length ? note(d.note) : { t: 'note', text: '' }];
  });
  const procF = pid => F('PID ' + pid, () => {
    const p = procs().find(x => x.pid === pid);
    if (!p) return [note('THIS PROCESS HAS ENDED OR IS NOT VISIBLE')];
    const ph = X.pidHist(pid);
    return [ring(p.cpu, 'CPU', p.name),
      graph([{ get: () => ph.cpu, color: 'main' }, { get: () => ph.mem, color: '#ffb31a' }], mx(ph.cpu, ph.mem) * 1.2, 'CPU % (main colour) · MEM % (amber)'),
      kv([['Name', p.name], ['PID', p.pid], ['Parent PID', p.parentPid], ['User', p.user], ['State', p.state], ['Priority', p.priority], ['Memory', P(p.mem, 2) + ' · ' + B(p.memRss * 1024)], ['Virtual memory', B(p.memVsz * 1024)], ['Started', p.started], ['Path', p.path], ['Command line', priv(((p.command || '') + ' ' + (p.params || '')).trim())]]),
      btns([{ l: 'TERMINATE', danger: 1, act: () => X.act('proc.kill', { pid }) }, { l: 'SUSPEND', act: () => X.act('proc.suspend', { pid }) }, { l: 'RESUME', act: () => X.act('proc.resume', { pid }) },
        { l: 'PRIORITY LOW', act: () => X.act('proc.priority', { pid, level: 'low' }) }, { l: 'PRIORITY NORMAL', act: () => X.act('proc.priority', { pid, level: 'normal' }) }, { l: 'PRIORITY HIGH', act: () => X.act('proc.priority', { pid, level: 'high' }) }]),
      list([{ title: 'CONNECTIONS', sub: conns().filter(c => c.pid === pid).length + ' open', go: () => pConnF(pid) }, { title: 'THREADS', sub: 'live thread list', go: () => pDetF(pid, 'threads') },
        { title: 'OPEN FILES', sub: 'handles / descriptors', go: () => pDetF(pid, 'files') }, { title: 'LOADED MODULES', sub: 'libraries', go: () => pDetF(pid, 'modules') }])];
  }, { needs: ['procs', 'conns'] });
  const procsF = () => F('PROCESSES', () => [table(procCols, procs(), r => procF(r.pid), r => r.pid)], { needs: ['procs'], st: { sort: 2, dir: -1 } });

  const displaysF = () => F('DISPLAYS', () => {
    const d = snap('devices', {}, 60000); if (!d) return [L()];
    return [table([{ l: 'MODEL', v: r => r.model || r.deviceName, s: r => r.model }, { l: 'RESOLUTION', v: r => r.resolutionX + '×' + r.resolutionY, s: r => r.resolutionX }, { l: 'REFRESH', v: r => r.currentRefreshRate + ' Hz', s: r => r.currentRefreshRate }, { l: 'CONNECTION', v: r => r.connection, s: r => r.connection }, { l: 'MAIN', v: r => r.main ? 'yes' : '', s: r => r.main }], arr(d.displays), null, (r, i) => i)];
  });
  const gpuF = i => F('GPU ' + i, () => {
    const g = gpus()[i]; if (!g) return [L()];
    return [ring(g.utilizationGpu || 0, 'GPU', g.model), graph([{ get: () => h('gpu' + i), color: 'main' }], 100, 'UTILISATION %'),
      kv([['Model', g.model], ['Vendor', g.vendor], ['VRAM', g.vram && g.vram + ' MB'], ['Memory used', g.memoryUsed != null ? g.memoryUsed + ' MB' : undefined], ['Temperature', g.temperatureGpu != null ? TEMP(g.temperatureGpu) : undefined], ['Core clock', g.clockCore && g.clockCore + ' MHz'], ['Memory clock', g.clockMemory && g.clockMemory + ' MHz'], ['Power', g.powerDraw && g.powerDraw + ' W'], ['Driver', g.driverVersion], ['Bus', g.bus]]),
      list([{ title: 'DISPLAYS', sub: 'attached monitors', go: () => displaysF() }])];
  }, { needs: ['gpu'] });
  const gpusF = () => F('GPU', () => [gpus().length ? list(gpus().map((g, i) => ({ title: g.model || 'GPU ' + i, sub: g.vendor, pct: g.utilizationGpu || 0, right: g.utilizationGpu != null ? P(g.utilizationGpu) : '', go: () => gpuF(i) }))) : note('NO GPU REPORTED BY THIS SYSTEM')], { needs: ['gpu'] });

  const sensors = () => {
    const t = med().temp || {}, o = [];
    if (t.main != null) o.push({ k: 'cpu', n: 'CPU PACKAGE', v: t.main });
    arr(t.cores).forEach((v, i) => { if (v != null) o.push({ k: 'core' + i + 't', n: 'CORE ' + i, v }); });
    gpus().forEach((g, i) => { if (g.temperatureGpu != null) o.push({ k: 'gpu' + i + 't', n: 'GPU ' + i, v: g.temperatureGpu }); });
    const b = med().battery; if (b && b.temperature) o.push({ k: 'batt', n: 'BATTERY', v: b.temperature });
    return o;
  };
  const sensorF = k => F('SENSOR', f => { const s = sensors().find(x => x.k === k); return [ring(s ? s.v : 0, s ? s.n : '', s ? TEMP(s.v) : ''), graph([{ get: () => h('t:' + k), color: 'main' }], 110, 'LIVE °C'), ...(k === 'cpu' ? timeline(f, [['temp', 'main']], 'CPU TEMPERATURE °C', 110) : []), note('Alert threshold: CPU temperature above 85 °C raises an alert.')]; });
  const fanF = fan => F(fan.label, () => [kv([['Fan', fan.label], ['Speed', fan.rpm + ' RPM'], ['PWM value', fan.pwm == null ? undefined : fan.pwm + ' / 255'], ['PWM control path', fan.pwmPath || 'not available']]),
    fan.pwmPath ? btns([{ l: 'SET 40% (EXPERIMENTAL)', danger: 1, act: () => X.act('fan.set', { path: fan.pwmPath, value: 102 }) }, { l: 'SET 70% (EXPERIMENTAL)', danger: 1, act: () => X.act('fan.set', { path: fan.pwmPath, value: 179 }) }, { l: 'SET 100% (EXPERIMENTAL)', danger: 1, act: () => X.act('fan.set', { path: fan.pwmPath, value: 255 }) }]) : note('This fan does not expose a PWM control.'),
    note('Fan writing is experimental, Linux only, and must be switched on in SETTINGS. It asks for administrator approval and typed confirmation. Setting a fan too low can overheat hardware; reboot restores firmware control.')]);
  const fansF = () => F('FANS', () => {
    const d = snap('fans', {}, 3000); if (!d) return [L()];
    return [arr(d.rows).length ? table([{ l: 'FAN', v: r => r.label, s: r => r.label }, { l: 'RPM', v: r => r.rpm, s: r => r.rpm }, { l: 'PWM', v: r => (r.pwm == null ? '' : r.pwm), s: r => r.pwm }], d.rows, r => fanF(r), r => r.id) : note(d.note || 'NO FAN SENSORS FOUND')];
  });
  const thermF = () => F('THERMALS & FANS', () => {
    const s = sensors();
    return [list([{ title: 'FANS', sub: 'fan speeds (Linux)', go: fansF }]), s.length ? list(s.map(x => ({ title: x.n, sub: 'sensor', pct: x.v, right: TEMP(x.v), go: () => sensorF(x.k) }))) : note('NO TEMPERATURE SENSORS EXPOSED. Linux: install lm-sensors and run sensors-detect. Windows: often needs administrator rights or vendor drivers. Fan speeds are not available through this data source.')];
  }, { needs: ['gpu'] });

  const svcF = name => F('SERVICE · ' + name, () => {
    const sv = arr(snap('services', {}, 30000)).find(x => x.name === name); if (!sv) return [L()];
    const dt = snap('svcDetail', { name }, 15000), pr = (dt && dt.props) || {};
    return [kv([['Name', sv.name], ['Running', sv.running ? 'yes' : 'no'], ['Start mode', sv.startmode], ['PIDs', arr(sv.pids).join(', ')], ['CPU', P(sv.cpu, 1)], ['Memory', P(sv.mem, 1)]]),
      btns([{ l: 'START', act: () => X.act('svc.control', { name, verb: 'start' }) }, { l: 'STOP', danger: 1, act: () => X.act('svc.control', { name, verb: 'stop' }) }, { l: 'RESTART', act: () => X.act('svc.control', { name, verb: 'restart' }) },
        { l: 'ENABLE AT BOOT', act: () => X.act('svc.boot', { name, mode: 'enable' }) }, { l: 'DISABLE AT BOOT', act: () => X.act('svc.boot', { name, mode: 'disable' }) }]),
      dt ? kv([['Description', pr.Description], ['State', [pr.ActiveState, pr.SubState].filter(Boolean).join(' / ')], ['Last started', pr.ActiveEnterTimestamp], ['Requires', pr.Requires], ['Starts after', pr.After], ['Wanted by', pr.WantedBy], ['Start type', pr.StartType], ['Dependents', pr.Dependents], ['Unit file', pr.FragmentPath]]) : L(),
      dt && arr(dt.log).length ? table([{ l: 'RECENT LOG LINES', v: r => r, s: r => r }], dt.log, null, (r, i) => i) : note((dt && dt.note) || '')];
  });
  const startItemF = it => F(it.name, () => [kv([['Name', it.name], ['Command', priv(it.command)], ['Source', it.source], ['Enabled at login', it.enabled === undefined ? 'unknown' : it.enabled ? 'yes' : 'no']]),
    btns([{ l: 'DISABLE AT LOGIN', danger: 1, act: () => X.act('startup.toggle', { id: it.id, enable: false }) }, { l: 'ENABLE AT LOGIN', act: () => X.act('startup.toggle', { id: it.id, enable: true }) }]),
    note('Changes the current user\'s startup entry only. Nothing is deleted, and the change can be undone from the Action Log.')]);
  const startF = () => F('STARTUP & SERVICES', () => {
    const sv = snap('services', {}, 30000), st = snap('startup', {}, 60000);
    return [st ? table([{ l: 'STARTUP ITEM', v: r => r.name, s: r => r.name }, { l: 'COMMAND', v: r => priv(r.command), s: r => r.command }, { l: 'ENABLED', v: r => (r.enabled === undefined ? '?' : r.enabled ? 'yes' : 'no'), s: r => (r.enabled ? 1 : 0) }, { l: 'SOURCE', v: r => r.source, s: r => r.source }], arr(st), r => startItemF(r), (r, i) => r.id || i) : L(),
      sv ? table([{ l: 'SERVICE', v: r => r.name, s: r => r.name }, { l: 'RUNNING', v: r => r.running ? 'yes' : 'no', s: r => r.running ? 1 : 0 }, { l: 'START MODE', v: r => r.startmode, s: r => r.startmode }, { l: 'CPU', v: r => P(r.cpu, 1), s: r => r.cpu }, { l: 'MEM', v: r => P(r.mem, 1), s: r => r.mem }], arr(sv), r => svcF(r.name), r => r.name) : L()];
  });

  const cpuM = () => F('PROCESSOR', () => [list([
    { title: 'CORES & THREADS', sub: arr(cpu().cores).length + ' logical cores · ' + HZ(cpu().avgMhz), pct: cpu().pct, right: P(cpu().pct), go: coresF, hot: [-.4, .25, 0] },
    { title: 'PROCESSES', sub: procs().length ? procs().length + ' running' : 'live process table', go: procsF, hot: [-1.5, .15, 1.3] },
    { title: 'GPU', sub: gpus()[0] ? gpus()[0].model : 'graphics', go: gpusF, hot: [1.35, .15, .2] },
    { title: 'THERMALS & FANS', sub: sensors()[0] ? TEMP(sensors()[0].v) : 'temperature sensors', go: thermF, hot: [-.4, .7, 0] },
    { title: 'STARTUP & SERVICES', sub: 'startup items · services', go: startF, hot: [1.3, .1, -1.2] }])], { model: 0 });

  /* ================= MEMORY ================= */
  const memOvF = () => F('RAM OVERVIEW', f => {
    const m = mem();
    return [ring(memPct(), 'RAM', B(m.used) + ' / ' + B(m.total)), ...timeline(f, [['mem', 'main'], ['swap', '#ffb31a']], 'RAM % (main) · SWAP % (amber)', 100),
      kv([['Total', B(m.total)], ['Used', B(m.used)], ['Available', B(m.available)], ['Free', B(m.free)], ['Cached', B(m.cached)], ['Buffers', B(m.buffers)], ['Swap used', B(m.swapUsed) + ' / ' + B(m.swapTotal)]]),
      btns([{ l: 'DROP CACHES (LINUX)', act: () => X.act('mem.dropcaches', {}) }])];
  });
  const slotF = i => F('SLOT ' + i, () => {
    const l = snap('memLayout', {}, 3600000), s = arr(l)[i]; if (!s) return [L()];
    return [kv([['Size', B(s.size)], ['Type', s.type], ['Speed', s.clockSpeed && s.clockSpeed + ' MHz'], ['Form factor', s.formFactor], ['Bank', s.bank], ['Manufacturer', s.manufacturer], ['Part number', s.partNum], ['Serial number', priv(s.serialNum)], ['Voltage min / max / configured', [s.voltageMin, s.voltageMax, s.voltageConfigured].join(' / ')]])];
  });
  const slotsF = () => F('MEMORY SLOTS', () => {
    const l = snap('memLayout', {}, 3600000); if (!l) return [L()];
    return [arr(l).length ? list(arr(l).map((s, i) => ({ title: 'SLOT ' + i, sub: s.size ? B(s.size) + ' ' + (s.type || '') + ' ' + (s.clockSpeed || '') + ' MHz' : 'EMPTY', go: () => slotF(i) }))) : note('SLOT DETAILS NOT AVAILABLE (Linux often requires root).')];
  });
  const swapUsersF = () => F('SWAPPED-OUT PROCESSES', () => {
    const d = snap('swapUsers', {}, 10000); if (!d) return [L()];
    return [arr(d.rows).length ? table([{ l: 'PID', v: r => r.pid, s: r => r.pid }, { l: 'NAME', v: r => r.name, s: r => r.name }, { l: 'IN SWAP', v: r => B(r.bytes), s: r => r.bytes }], d.rows, r => procF(r.pid), r => r.pid) : note(d.note || 'NO PROCESS IS USING SWAP')];
  }, { st: { sort: 2, dir: -1 }, needs: ['procs'] });
  const swapF = () => F('SWAP / PAGEFILE', f => [ring(swapPct(), 'SWAP', B(mem().swapUsed) + ' / ' + B(mem().swapTotal)), ...timeline(f, [['swap', 'main']], 'SWAP %', 100), kv([['Total', B(mem().swapTotal)], ['Used', B(mem().swapUsed)]]), list([{ title: 'SWAPPED-OUT PROCESSES', sub: 'which processes live in swap', go: swapUsersF }])]);
  const topMemF = () => F('TOP CONSUMERS', () => [table(procCols, procs(), r => procF(r.pid), r => r.pid)], { needs: ['procs'], st: { sort: 3, dir: -1 } });
  const leakF = () => F('LEAK WATCH', () => {
    const sus = X.leaks();
    return [sus.length ? table([{ l: 'PID', v: r => r.pid, s: r => r.pid }, { l: 'NAME', v: r => r.name, s: r => r.name }, { l: 'GROWTH', v: r => '+' + P(r.growth, 1), s: r => r.growth }, { l: 'EST. PER HOUR', v: r => '+' + P(r.perHour, 1), s: r => r.perHour }], sus, r => procF(r.pid), r => r.pid)
      : note('NO STEADILY GROWING PROCESSES DETECTED YET. The watch needs a few minutes of samples while this page or any process page is open.')];
  }, { needs: ['procs'] });
  const memM = () => F('MEMORY', () => [list([
    { title: 'RAM OVERVIEW', sub: B(mem().used) + ' / ' + B(mem().total), pct: memPct(), right: P(memPct()), go: memOvF, hot: [0, .85, .1] },
    { title: 'MEMORY SLOTS', sub: 'physical modules', go: slotsF, hot: [0, .08, .1] },
    { title: 'SWAP / PAGEFILE', sub: B(mem().swapUsed) + ' used', pct: swapPct(), right: P(swapPct()), go: swapF, hot: [0, -.7, .1] },
    { title: 'TOP CONSUMERS', sub: 'processes by memory', go: topMemF, hot: [1.1, .55, .1] },
    { title: 'LEAK WATCH', sub: X.leaks().length + ' suspects', go: leakF, hot: [-1.1, .55, .1] }])], { model: 1 });

  /* ================= STORAGE ================= */
  const attrF = (a, dev) => F('SMART ' + a.name, () => [{ t: 'graph', series: [{ get: () => X.smartHist(dev, a.id), color: 'main', full: true }], max: 255, label: 'VALUE OVER TIME (sampled hourly while HoloCore runs)' }, kv([['ID', a.id], ['Attribute', a.name], ['Value', a.value], ['Worst', a.worst], ['Threshold', a.thresh], ['Raw', a.raw], ['Failing now', a.failed ? 'YES' : 'no']]), note('Normalised values count down toward the threshold: lower is worse. What the raw number means depends on the drive vendor.')]);
  const smartF = d => F('SMART HEALTH', () => {
    const s = snap('smart', { device: d.device }, 120000); if (!s) return [L()]; if (s.error) return [note(s.error)];
    return [ring(100, s.passed === false ? 'FAILED' : s.passed ? 'PASSED' : 'UNKNOWN', s.model || '', s.passed !== false),
      kv([['Overall', s.passed === undefined ? 'unknown' : s.passed ? 'PASSED' : 'FAILED'], ['Temperature', s.temp != null ? TEMP(s.temp) : undefined], ['Power-on hours', s.hours], ['NVMe wear used', s.nvme ? s.nvme.percentage_used + '%' : undefined], ['NVMe unsafe shutdowns', s.nvme && s.nvme.unsafe_shutdowns], ['Media errors', s.nvme && s.nvme.media_errors]]),
      arr(s.attrs).length ? table([{ l: 'ID', v: r => r.id, s: r => r.id }, { l: 'ATTRIBUTE', v: r => r.name, s: r => r.name }, { l: 'VALUE', v: r => r.value, s: r => r.value }, { l: 'WORST', v: r => r.worst, s: r => r.worst }, { l: 'THRESH', v: r => r.thresh, s: r => r.thresh }, { l: 'RAW', v: r => r.raw, s: r => r.raw }], s.attrs, r => attrF(r, d.device), r => r.id) : note('No ATA attribute table (NVMe drives report the health log above).')];
  });
  const diskF = i => F('DISK ' + i, f => {
    const dl = snap('diskLayout', {}, 3600000), k = arr(dl)[i]; if (!k) return [L()];
    const io = fast().io || {}, bd = arr(snap('blockDevices', {}, 60000)), base = (k.device || '').split(/[\\/]/).pop();
    const parts = bd.filter(b => base && b.name.startsWith(base) && b.type !== 'disk');
    return [kv([['Model', k.name], ['Type', k.type], ['Size', B(k.size)], ['Interface', k.interfaceType], ['Firmware', k.firmwareRevision], ['Serial number', priv(k.serialNum)], ['Vendor', k.vendor], ['Device', k.device], ['SMART (basic)', k.smartStatus]]),
      graph([{ get: () => h('ior'), color: 'main' }, { get: () => h('iow'), color: '#ffb31a' }], mx(h('ior'), h('iow')) * 1.2, 'LIVE READ (main) · WRITE (amber)   ' + B(io.r || 0) + '/s · ' + B(io.w || 0) + '/s'),
      ...timeline(f, [['ior', 'main'], ['iow', '#ffb31a']], 'DISK READ / WRITE B/s'),
      parts.length ? table([{ l: 'PARTITION', v: r => r.name, s: r => r.name }, { l: 'FS', v: r => r.fsType, s: r => r.fsType }, { l: 'SIZE', v: r => B(r.size), s: r => r.size }, { l: 'MOUNT', v: r => r.mount, s: r => r.mount }, { l: 'LABEL', v: r => r.label, s: r => r.label }], parts, null, r => r.name) : note('Partition mapping for this disk is not available on this OS; see VOLUMES.'),
      list([{ title: 'SMART HEALTH', sub: 'attributes · needs smartmontools', go: () => smartF(k) }])];
  });
  const physF = () => F('PHYSICAL DISKS', () => {
    const dl = snap('diskLayout', {}, 3600000); if (!dl) return [L()];
    return [arr(dl).length ? list(arr(dl).map((d, i) => ({ title: d.name || 'Disk ' + i, sub: [d.type, B(d.size), d.interfaceType].filter(Boolean).join(' · '), go: () => diskF(i) }))) : note('NO PHYSICAL DISKS REPORTED')];
  });

  const folderF = (p, name) => F(name || p, () => {
    const r = X.scan('folder', p);
    if (!r.data) return [note('SCANNING ' + p + ' … ' + (r.progress || '')), btns([{ l: 'CANCEL SCAN', act: () => X.cancelScan('folder', p) }])];
    const items = r.data.filter(x => x.size > 0);
    return [{ t: 'treemap', items: items.slice(0, 60).map(x => ({ name: x.name, size: x.size, go: x.isDir ? () => folderF(x.path, x.name) : null })) },
      table([{ l: 'NAME', v: x => (x.isDir ? '▸ ' : '') + x.name, s: x => x.name }, { l: 'SIZE', v: x => B(x.size) + (x.approx ? ' +' : ''), s: x => x.size }, { l: 'PATH', v: x => x.path, s: x => x.path }], r.data, x => (x.isDir ? folderF(x.path, x.name) : null), x => x.path),
      btns([{ l: 'REVEAL IN FILE MANAGER', act: () => X.reveal(p) }, { l: 'RESCAN', act: () => X.rescan('folder', p) }])];
  }, { st: { sort: 1, dir: -1 } });
  const volF = v => F('VOLUME ' + v.mount, () => [ring(v.use, 'USED', B(v.used) + ' / ' + B(v.size)), kv([['Mount', v.mount], ['Filesystem', v.fs], ['Type', v.type], ['Size', B(v.size)], ['Used', B(v.used)], ['Available', B(v.available)], ['Read/write', v.rw === undefined ? undefined : v.rw ? 'read-write' : 'read-only']]),
    list([{ title: 'FOLDER MAP', sub: 'treemap of what uses the space · click folders to dive in', go: () => folderF(vpath(v), v.mount) }])]);
  const volsF = () => F('VOLUMES', () => [list(arr(slow().fs).map(v => ({ title: v.mount, sub: B(v.used) + ' / ' + B(v.size) + ' · ' + v.type, pct: v.use, right: P(v.use), go: () => volF(v) })))]);

  const fileF = f => F(f.name, () => [kv([['Path', f.path], ['Size', B(f.size)], ['Modified', new Date(f.mtime).toLocaleString()]]), btns([{ l: 'REVEAL', act: () => X.reveal(f.path) }, { l: 'MOVE TO TRASH', danger: 1, act: () => X.act('file.trash', { path: f.path }) }])]);
  const largestVolF = v => F('LARGEST · ' + v.mount, () => {
    const r = X.scan('largest', vpath(v)); if (!r.data) return [note('SCANNING… ' + (r.progress || ''))];
    return [table([{ l: 'FILE', v: x => x.name, s: x => x.name }, { l: 'SIZE', v: x => B(x.size), s: x => x.size }, { l: 'MODIFIED', v: x => new Date(x.mtime).toLocaleDateString(), s: x => x.mtime }, { l: 'PATH', v: x => x.path, s: x => x.path }], r.data, x => fileF(x), x => x.path)];
  }, { st: { sort: 1, dir: -1 } });
  const largestF = () => F('LARGEST FILES', () => [list(arr(slow().fs).map(v => ({ title: v.mount, sub: 'scan this volume for its biggest files', go: () => largestVolF(v) })))]);

  const targetF = (id, name) => F(name, () => {
    const p = X.preview('disk.clean', { target: id }); if (!p) return [L()];
    return [kv([['Items', p.count], ['Total size', B(p.bytes)]]), p.note ? note(p.note) : { t: 'note', text: '' },
      table([{ l: 'PATH', v: r => r.path, s: r => r.path }, { l: 'SIZE', v: r => B(r.size), s: r => r.size }], arr(p.sample), null, r => r.path),
      btns([{ l: 'CLEAN NOW (CONTROL MODE)', danger: 1, act: () => X.act('disk.clean', { target: id, dryRun: false }) }]), note('Showing the 40 largest items. Cleaning removes everything listed for this category.')];
  });
  const cleanF = () => F('CLEANUP CANDIDATES', () => [list([['temp', 'TEMPORARY FILES'], ['thumbs', 'THUMBNAIL CACHE'], ['trash', 'TRASH / RECYCLE BIN']].map(([id, n]) => { const p = X.preview('disk.clean', { target: id }); return { title: n, sub: p ? p.count + ' items · ' + B(p.bytes) : 'measuring…', go: () => targetF(id, n) }; }))]);

  const dupGroupF = g => F(B(g.size) + ' × ' + g.files.length, () => [kv([['Size each', B(g.size)], ['Copies', g.files.length], ['Wasted space', B(g.size * (g.files.length - 1))]]), table([{ l: 'PATH', v: r => r, s: r => r }], g.files, null, r => r),
    btns(g.files.slice(0, 6).map(p => ({ l: 'REVEAL ' + p.split(/[\\/]/).pop().slice(0, 14), act: () => X.reveal(p) }))), note('Matches are found by size plus a sample of the content (start and end of each file). Review before deleting.')]);
  const dupScanF = p => F('DUPLICATES · ' + p, () => {
    const r = X.scan('dupes', p); if (!r.data) return [note('SCANNING… ' + (r.progress || ''))];
    return [r.data.length ? list(r.data.map(g => ({ title: B(g.size) + ' × ' + g.files.length, sub: g.files[0].split(/[\\/]/).pop() + ' · wasted ' + B(g.size * (g.files.length - 1)), go: () => dupGroupF(g) }))) : note('NO DUPLICATES FOUND (files over 1 MB, scan limits apply)')];
  });
  const dupesF = () => F('DUPLICATES', () => [note('Pick where to scan. Nothing is hashed until you choose a location.'), list([...arr(slow().fs).map(v => ({ title: v.mount, sub: 'scan this volume (limited to 30 s)', go: () => dupScanF(vpath(v)) })), ...(X.home() ? [{ title: 'HOME FOLDER', sub: X.home(), go: () => dupScanF(X.home()) }] : [])])]);

  const remDevF = b => F(b.name, () => [kv([['Name', b.name], ['Label', b.label], ['Size', B(b.size)], ['Filesystem', b.fsType], ['Mount', b.mount], ['Model', b.model], ['Serial number', priv(b.serial)], ['Protocol', b.protocol]]), btns([{ l: 'EJECT SAFELY', act: () => X.act('disk.eject', { device: b.name, mount: b.mount }) }])]);
  const remF = () => F('REMOVABLE & USB', () => {
    const bd = arr(snap('blockDevices', {}, 30000)), rem = bd.filter(b => b.removable && b.type !== 'disk');
    return [rem.length ? list(rem.map(b => ({ title: b.name, sub: [b.label, B(b.size), b.mount].filter(Boolean).join(' · '), go: () => remDevF(b) }))) : note('NO REMOVABLE VOLUMES MOUNTED')];
  });
  const procIOF = () => F('PER-PROCESS DISK I/O', () => {
    const d = snap('procIO', {}, 3000); if (!d) return [L()];
    return [arr(d.rows).length ? table([{ l: 'PID', v: r => r.pid, s: r => r.pid }, { l: 'NAME', v: r => r.name, s: r => r.name }, { l: 'READ', v: r => B(r.r) + '/s', s: r => r.r }, { l: 'WRITE', v: r => B(r.w) + '/s', s: r => r.w }], d.rows, r => procF(r.pid), r => r.pid) : note(d.note || 'NO DATA YET')];
  }, { st: { sort: 3, dir: -1 }, needs: ['procs'] });
  const diskM = () => F('STORAGE', () => [list([
    { title: 'PHYSICAL DISKS', sub: 'drives · SMART health', go: physF, hot: [0, .5, 0] },
    { title: 'VOLUMES', sub: arr(slow().fs).length + ' mounted · folder map', go: volsF, hot: [-1.9, .2, 0] },
    { title: 'LARGEST FILES', sub: 'biggest files per volume', go: largestF, hot: [.6, .3, .6] },
    { title: 'CLEANUP CANDIDATES', sub: 'temp · cache · trash', go: cleanF, hot: [-1, .15, 1.3] },
    { title: 'DUPLICATES', sub: 'opt-in scan', go: dupesF, hot: [1, .3, -.5] },
    { title: 'REMOVABLE & USB', sub: 'eject drives', go: remF, hot: [1.9, .15, -.9] },
    { title: 'PER-PROCESS DISK I/O', sub: 'who is reading and writing', go: procIOF, hot: [0, -.55, .9] }])], { model: 2 });

  /* ================= NETWORK ================= */
  const adapterF = name => F(name, f => {
    const n = arr(fast().net).find(x => x.iface === name) || {}, i = arr(snap('ifaces', {}, 60000)).find(x => x.iface === name) || {};
    return [graph([{ get: () => h('rx:' + name), color: 'main' }, { get: () => h('tx:' + name), color: '#ffb31a' }], mx(h('rx:' + name), h('tx:' + name), 1024) * 1.2, 'LIVE DOWN (main) · UP (amber)   ▼ ' + B(n.rx || 0) + '/s  ▲ ' + B(n.tx || 0) + '/s'),
      ...timeline(f, [['rx', 'main'], ['tx', '#ffb31a']], 'ALL INTERFACES DOWN (main) · UP (amber) B/s'),
      kv([['Interface', name], ['State', n.up ? 'up' : i.operstate], ['IPv4', i.ip4], ['Subnet', i.ip4subnet], ['IPv6', i.ip6], ['MAC', priv(i.mac)], ['Type', i.type], ['Speed', i.speed && i.speed + ' Mbit/s'], ['Duplex', i.duplex], ['MTU', i.mtu], ['DHCP', i.dhcp === undefined ? undefined : i.dhcp ? 'yes' : 'no'], ['DNS suffix', i.dnsSuffix], ['Errors rx / tx', (n.rxErr || 0) + ' / ' + (n.txErr || 0)], ['Drops rx / tx', (n.rxDrop || 0) + ' / ' + (n.txDrop || 0)]])];
  });
  const adaptersF = () => F('ADAPTERS', () => {
    const ifs = arr(snap('ifaces', {}, 60000)), live = arr(fast().net);
    const names = [...new Set([...live.map(n => n.iface), ...ifs.filter(i => !i.internal).map(i => i.iface)])];
    return [names.length ? list(names.map(nm => { const n = live.find(x => x.iface === nm) || {}, i = ifs.find(x => x.iface === nm) || {}; return { title: nm, sub: (i.ip4 || '') + ' ▼' + B(n.rx || 0) + '/s ▲' + B(n.tx || 0) + '/s', go: () => adapterF(nm) }; })) : L()];
  });
  const connsF = () => F('CONNECTIONS', () => [table(connCols, conns(), r => connF(r), (r, i) => r.protocol + r.localPort + r.peerAddress + i)], { needs: ['conns'], st: { sort: 3, dir: 1 } });
  const portF = c => F('PORT ' + c.localPort, () => [kv([['Protocol', c.protocol], ['Bind address', c.localAddress], ['Port', c.localPort], ['Exposure', ['0.0.0.0', '::', '*', ''].includes(c.localAddress) ? 'ALL INTERFACES (reachable from the network)' : 'local only'], ['Process', c.process], ['PID', c.pid]]), c.pid > 0 ? list([{ title: 'OWNING PROCESS', sub: c.process, go: () => procF(c.pid) }]) : note('Owner unknown.')]);
  const listenF = () => F('LISTENING PORTS', () => [table([{ l: 'PROTO', v: r => r.protocol, s: r => r.protocol }, { l: 'PORT', v: r => r.localPort, s: r => +r.localPort }, { l: 'BIND', v: r => r.localAddress, s: r => r.localAddress }, { l: 'EXPOSED', v: r => ['0.0.0.0', '::', '*', ''].includes(r.localAddress) ? 'YES' : '', s: r => ['0.0.0.0', '::', '*', ''].includes(r.localAddress) ? 1 : 0 }, { l: 'PROCESS', v: r => r.process, s: r => r.process }],
    conns().filter(c => /LISTEN/i.test(c.state)), r => portF(r), (r, i) => r.protocol + r.localPort + i)], { needs: ['conns'], st: { sort: 1, dir: 1 } });
  const wifiNetF = n => F(n.ssid || 'HIDDEN', () => [ring(Math.max(0, Math.min(100, 2 * ((n.signalLevel || -100) + 100))), 'SIGNAL', (n.signalLevel || '?') + ' dBm', true), kv([['SSID', n.ssid], ['BSSID', priv(n.bssid)], ['Channel', n.channel], ['Frequency', n.frequency && n.frequency + ' MHz'], ['Security', arr(n.security).join(', ')], ['Quality', n.quality && n.quality + '%']])]);
  const wifiF = () => F('WI-FI', () => {
    const nets = snap('wifiNets', {}, 15000), cur = arr(slow().wifi)[0];
    return [cur ? kv([['Connected to', cur.ssid], ['Signal', cur.signalLevel + ' dBm'], ['Channel', cur.channel], ['Security', cur.security], ['Link speed', cur.txRate && cur.txRate + ' Mbit/s']]) : note('NOT CONNECTED TO WI-FI (or no Wi-Fi adapter)'),
      nets ? table([{ l: 'SSID', v: r => r.ssid || '(hidden)', s: r => r.ssid }, { l: 'SIGNAL', v: r => r.signalLevel + ' dBm', s: r => r.signalLevel }, { l: 'CHANNEL', v: r => r.channel, s: r => r.channel }, { l: 'SECURITY', v: r => arr(r.security).join(', '), s: r => arr(r.security).join() }], arr(nets), r => wifiNetF(r), (r, i) => (r.bssid || '') + i) : L(),
      arr(nets).length ? { t: 'bars', title: 'NETWORKS PER CHANNEL (crowded channels slow Wi-Fi)', items: Object.entries(arr(nets).reduce((a, n) => { a[n.channel] = (a[n.channel] || 0) + 1; return a; }, {})).sort((a, b) => a[0] - b[0]).map(([c, n]) => ({ label: 'CH ' + c, value: n })) } : note(''),
      btns([{ l: 'WI-FI OFF (CONTROL MODE)', act: () => X.act('net.wifi', { state: 'off' }) }, { l: 'WI-FI ON', act: () => X.act('net.wifi', { state: 'on' }) }])];
  });
  const latF = () => F('LATENCY & DNS', () => {
    const gw = snap('gateway', {}, 60000), dn = snap('dns', {}, 60000), l = X.lat();
    return [kv([['Default gateway', typeof gw === 'string' ? gw : undefined], ['DNS servers', dn && dn.servers ? dn.servers.join(', ') : undefined], ['Last ping', l.last ? l.last.host + ' → ' + (l.last.ms >= 0 ? l.last.ms.toFixed(1) + ' ms' : 'no reply') : '—']]),
      graph([{ get: () => l.hist, color: 'main' }], mx(l.hist, 50) * 1.2, 'LATENCY ms'),
      btns([{ l: 'PING GATEWAY', act: () => X.ping('gateway') }, { l: 'PING CUSTOM HOST', act: () => X.ping('custom') }, { l: 'DNS TEST', act: () => X.dnsTest() }, { l: 'FLUSH DNS CACHE (CONTROL MODE)', act: () => X.act('net.flushdns', {}) }]),
      note('Pings and DNS tests only happen when you press a button. Set the custom host and allow DNS lookups in SETTINGS.')];
  });
  const fwRulesF = () => F('FIREWALL RULES', () => {
    const d = snap('fwRules', {}, 30000); if (!d) return [L()];
    return [arr(d.rows).length ? table([{ l: 'RULE', v: r => r.name, s: r => r.name }, { l: 'ENABLED', v: r => r.enabled, s: r => r.enabled }, { l: 'ACTION', v: r => r.action, s: r => r.action }, { l: 'DIRECTION', v: r => r.dir, s: r => r.dir }], d.rows, null, (r, i) => i) : note(d.note || 'NO RULES')];
  });
  const fwF = () => F('FIREWALL', () => { const f = snap('firewall', {}, 60000); return [f ? note(f.text || f.error || 'unavailable') : L(), list([{ title: 'RULES', sub: 'list of firewall rules', go: fwRulesF }]), note('To block one address, open it from CONNECTIONS and use BLOCK THIS ADDRESS (Control mode).')]; });
  const netM = () => F('NETWORK', () => [list([
    { title: 'ADAPTERS', sub: arr(fast().net).length + ' interfaces · live traffic', go: adaptersF, hot: [-1.7, .95, 0] },
    { title: 'CONNECTIONS', sub: conns().length ? conns().length + ' open' : 'every open connection', go: connsF, hot: [0, .5, 1] },
    { title: 'LISTENING PORTS', sub: 'what accepts connections', go: listenF, hot: [1.7, .95, 0] },
    { title: 'WI-FI', sub: 'networks · signal', go: wifiF, hot: [0, 1.6, .6] },
    { title: 'LATENCY & DNS', sub: 'ping · resolvers', go: latF, hot: [-.9, -.4, .8] },
    { title: 'FIREWALL', sub: 'status (read-only)', go: fwF, hot: [.9, -.5, .8] }])], { model: 3 });

  /* ================= DOCK ================= */
  const systemF = () => F('SYSTEM', () => {
    const o = snap('osInfo', {}, 60000); if (!o) return [L()];
    const os = o.os || {}, t = o.time || {}, b = o.bios || {}, bd = o.board || {}, sy = o.system || {};
    return [kv([['Operating system', ((os.distro || '') + ' ' + (os.release || '')).trim()], ['Kernel', os.kernel], ['Architecture', os.arch], ['Hostname', os.hostname], ['Platform', os.platform], ['Build', os.build], ['Uptime', DUR(t.uptime)], ['Time zone', t.timezone],
      ['BIOS', ((b.vendor || '') + ' ' + (b.version || '')).trim()], ['BIOS date', b.releaseDate], ['Board', ((bd.manufacturer || '') + ' ' + (bd.model || '')).trim()], ['System', ((sy.manufacturer || '') + ' ' + (sy.model || '')).trim()], ['Serial number', priv(sy.serial)]]),
      btns([{ l: 'EXPORT REPORT (JSON)', act: () => X.exportReport() }, { l: 'CHECK FOR UPDATES', act: () => X.checkUpdates() }]),
      arr(o.users).length ? table([{ l: 'USER', v: r => r.user, s: r => r.user }, { l: 'TTY', v: r => r.tty, s: r => r.tty }, { l: 'LOGIN', v: r => r.date + ' ' + r.time, s: r => r.date }], arr(o.users), null, (r, i) => i) : note('')];
  });
  const powerF = () => F('POWER', () => {
    const b = med().battery || {};
    return [b.hasBattery ? ring(b.percent, 'BATTERY', b.isCharging ? 'CHARGING' : b.acConnected ? 'AC POWER' : 'ON BATTERY', true) : note('NO BATTERY DETECTED (desktop PC)'),
      kv([['Charge', b.hasBattery ? b.percent + '%' : undefined], ['Charging', b.hasBattery ? (b.isCharging ? 'yes' : 'no') : undefined], ['Time remaining', b.timeRemaining ? b.timeRemaining + ' min' : undefined], ['Cycle count', b.cycleCount], ['Health', b.maxCapacity && b.designedCapacity ? P(b.maxCapacity / b.designedCapacity * 100, 0) : undefined], ['Voltage', b.voltage && b.voltage + ' V'], ['Model', b.model], ['Manufacturer', b.manufacturer]]),
      btns([{ l: 'POWER SAVER', act: () => X.act('power.plan', { plan: 'saver' }) }, { l: 'BALANCED', act: () => X.act('power.plan', { plan: 'balanced' }) }, { l: 'PERFORMANCE', act: () => X.act('power.plan', { plan: 'performance' }) },
        { l: 'LOCK', act: () => X.act('power.lock', {}) }, { l: 'SLEEP', act: () => X.act('power.sleep', {}) }, { l: 'RESTART', danger: 1, act: () => X.act('power.restart', {}) }, { l: 'SHUT DOWN', danger: 1, act: () => X.act('power.shutdown', {}) }]),
      btns([{ l: 'VOLUME 0%', act: () => X.act('audio.volume', { level: 0 }) }, { l: 'VOLUME 25%', act: () => X.act('audio.volume', { level: 25 }) }, { l: 'VOLUME 50%', act: () => X.act('audio.volume', { level: 50 }) }, { l: 'VOLUME 75%', act: () => X.act('audio.volume', { level: 75 }) }, { l: 'VOLUME 100%', act: () => X.act('audio.volume', { level: 100 }) }]),
      btns([{ l: 'BRIGHTNESS 25%', act: () => X.act('display.brightness', { level: 25 }) }, { l: 'BRIGHTNESS 50%', act: () => X.act('display.brightness', { level: 50 }) }, { l: 'BRIGHTNESS 75%', act: () => X.act('display.brightness', { level: 75 }) }, { l: 'BRIGHTNESS 100%', act: () => X.act('display.brightness', { level: 100 }) }]),
      note('Power, volume and brightness buttons need Control mode (Settings).')];
  });
  const devicesF = () => F('DEVICES', () => {
    const d = snap('devices', {}, 60000); if (!d) return [L()];
    const t = (title, rows, cols) => arr(rows).length ? [note(title), table(cols, arr(rows), null, (r, i) => i)] : [];
    return [...t('USB DEVICES', d.usb, [{ l: 'NAME', v: r => r.name, s: r => r.name }, { l: 'MANUFACTURER', v: r => r.manufacturer, s: r => r.manufacturer }, { l: 'TYPE', v: r => r.type, s: r => r.type }]),
      ...t('BLUETOOTH', d.bluetooth, [{ l: 'NAME', v: r => r.name, s: r => r.name }, { l: 'TYPE', v: r => r.type, s: r => r.type }, { l: 'CONNECTED', v: r => r.connected ? 'yes' : 'no', s: r => r.connected }]),
      ...t('AUDIO', d.audio, [{ l: 'NAME', v: r => r.name, s: r => r.name }, { l: 'TYPE', v: r => r.type, s: r => r.type }, { l: 'STATUS', v: r => r.status, s: r => r.status }]),
      ...t('PRINTERS', d.printer, [{ l: 'NAME', v: r => r.name, s: r => r.name }, { l: 'STATUS', v: r => r.status, s: r => r.status }]),
      list([{ title: 'DISPLAYS', sub: 'monitors', go: () => displaysF() }])];
  });
  const alertsF = () => F('ALERTS', () => [X.alerts().length ? table([{ l: 'TIME', v: r => new Date(r.ts).toLocaleTimeString(), s: r => r.ts }, { l: 'ALERT', v: r => r.msg, s: r => r.msg }], X.alerts(), null, r => r.ts + r.key) : note('NO ALERTS YET. Rules: CPU > 90% for 30 s, memory > 90%, swap > 80%, disk > 90%, CPU > 85 °C, battery < 15%, a process above 50% CPU for 2 min.')], { st: { sort: 0, dir: -1 } });
  const logEntryF = e => F('ACTION ' + e.action, () => [kv([['Time', new Date(e.ts).toLocaleString()], ['Action', e.action], ['Arguments', JSON.stringify(e.args)], ['Result', e.ok ? 'OK' : 'FAILED'], ['Message', e.message]]), e.undo ? btns([{ l: 'UNDO THIS ACTION', act: () => X.undo(e.id) }]) : note('This action cannot be undone.')]);
  const logF = () => F('ACTION LOG', () => {
    const lg = snap('actionLog', {}, 2000); if (!lg) return [L()];
    return [arr(lg).length ? table([{ l: 'TIME', v: r => new Date(r.ts).toLocaleString(), s: r => r.ts }, { l: 'ACTION', v: r => r.action, s: r => r.action }, { l: 'RESULT', v: r => r.ok ? 'OK' : 'FAILED', s: r => r.ok ? 1 : 0 }, { l: 'MESSAGE', v: r => r.message, s: r => r.message }], arr(lg), r => logEntryF(r), r => r.id) : note('NO CONTROL-MODE ACTIONS YET')];
  }, { st: { sort: 0, dir: -1 } });
  const settingsF = () => F('SETTINGS', () => {
    const s = S().set || {}, T = (label, k) => ({ label, type: 'toggle', value: !!s[k], set: v => X.setSetting(k, v) }), N = (label, k) => ({ label, type: 'number', value: s[k], set: v => X.setSetting(k, +v) }),
      Sel = (label, k, options) => ({ label, type: 'select', value: s[k], options, set: v => X.setSetting(k, v) }), SelN = (label, k, options) => ({ label, type: 'select', value: String(s[k]), options: options.map(String), set: v => X.setSetting(k, +v) });
    const grp = t => note('— ' + t + ' —');
    return [grp('GENERAL'), { t: 'form', items: [Sel('Theme colour', 'theme', ['#39ff7a', '#19e6ff', '#ffb31a', '#e8f4ff']), T('Reduce motion', 'reduceMotion'), T('Plain 2D mode (no 3D, lists only)', 'plainMode'), Sel('Temperature unit', 'tempUnit', ['C', 'F']), Sel('Size units', 'byteUnits', ['iec', 'si'])] },
      grp('STARTUP & WINDOW'), { t: 'form', items: [T('Run at startup', 'startup'), T('Start minimised (floating window only)', 'startMini'), N('Start delay (seconds)', 'startDelay'), T('Close button shrinks to the floating window', 'closeToMini'),
        Sel('Floating window layout', 'miniLayout', ['rings', 'ticker', 'graph']), N('Floating window opacity % (30-100)', 'miniOpacity'), Sel('Floating window corner', 'miniCorner', ['tl', 'tr', 'bl', 'br'])] },
      grp('DATA & HISTORY'), { t: 'form', items: [SelN('Live update interval (seconds)', 'pollSec', [1, 2, 5]), T('Save history to disk', 'historyOn'), N('Keep history for (days, 1-365)', 'historyDays'), T('Check for updates automatically', 'autoUpdate')] },
      btns([{ l: 'CLEAR ALL SAVED HISTORY & LOGS', danger: 1, act: () => X.clearData() }, { l: 'CHECK FOR UPDATES NOW', act: () => X.checkUpdates() }]),
      grp('ALERTS'), { t: 'form', items: [T('Show desktop notifications', 'notifications'), N('CPU load alert above %', 'alertCpu'), N('Memory alert above %', 'alertMem'), N('Disk usage alert above %', 'alertDisk'), N('CPU temperature alert above °C', 'alertTemp'), N('Battery alert below %', 'alertBatt'), N('Alert cooldown (minutes)', 'alertCooldownMin')] },
      grp('CONTROL MODE'), { t: 'form', items: [T('CONTROL MODE (allow changing system settings)', 'control'), N('Auto-lock after (minutes)', 'autoLockMin'), { label: 'Extra protected process names (comma separated)', type: 'text', value: s.protectedExtra || '', set: v => X.setSetting('protectedExtra', String(v).trim()) }, T('Experimental fan control (Linux, risky)', 'experimentalFans')] },
      grp('PRIVACY & NETWORK'), { t: 'form', items: [T('Privacy mode (hide serials, MAC addresses, command lines; redact exports)', 'privacy'), T('Allow DNS lookups (reverse DNS / DNS test)', 'dnsLookups'), { label: 'Custom ping host', type: 'text', value: s.pingHost || '', set: v => X.setSetting('pingHost', String(v).trim()) }] },
      note('Hotkeys: Ctrl/Cmd+Alt+M toggles the floating window. Ctrl/Cmd+Alt+C toggles click-through for it.')];
  });

  const models = [
    { id: 'cpu', title: 'PROCESSOR', sub: () => P(cpu().pct) + ' load', go: cpuM },
    { id: 'mem', title: 'MEMORY', sub: () => P(memPct()) + ' used', go: memM },
    { id: 'disk', title: 'STORAGE', sub: () => arr(slow().fs).length + ' volumes', go: diskM },
    { id: 'net', title: 'NETWORK', sub: () => 'live traffic', go: netM }];
  const docks = [
    { id: 'system', title: 'SYSTEM', icon: '◈', go: systemF }, { id: 'power', title: 'POWER', icon: '⚡', go: powerF }, { id: 'devices', title: 'DEVICES', icon: '⌁', go: devicesF },
    { id: 'alerts', title: 'ALERTS', icon: '⚠', go: alertsF }, { id: 'log', title: 'ACTION LOG', icon: '☰', go: logF }, { id: 'settings', title: 'SETTINGS', icon: '⚙', go: settingsF }];

  const root = () => F('HOME', () => [note('PLAIN MODE — pick a system to inspect'), list(models.map(m => ({ title: m.title, sub: m.sub(), go: m.go }))), list(docks.map(d => ({ title: d.title, sub: 'system-wide', go: d.go })))]);
  // global search: returns [{label, kind, path: () => frames[]}]
  function search(q) {
    q = (q || '').toLowerCase().trim(); if (!q) return [];
    const out = [], m = (s) => String(s || '').toLowerCase().includes(q);
    const root = [[cpuM, [['Cores & threads', coresF], ['Processes', procsF], ['GPU', gpusF], ['Thermals & fans', thermF], ['Startup & services', startF], ['Fans', fansF]]], [memM, [['RAM overview', memOvF], ['Memory slots', slotsF], ['Swap / pagefile', swapF], ['Swapped-out processes', swapUsersF], ['Top memory consumers', topMemF], ['Leak watch', leakF]]],
      [diskM, [['Physical disks', physF], ['Volumes', volsF], ['Largest files', largestF], ['Cleanup candidates', cleanF], ['Duplicates', dupesF], ['Removable & USB', remF], ['Per-process disk I/O', procIOF]]], [netM, [['Adapters', adaptersF], ['Connections', connsF], ['Listening ports', listenF], ['Wi-Fi', wifiF], ['Latency & DNS', latF], ['Firewall', fwF], ['Firewall rules', fwRulesF]]]];
    root.forEach(([mf, subs]) => subs.forEach(([n, f]) => { if (m(n)) out.push({ label: n, kind: 'section', path: () => [mf(), f()] }); }));
    docks.forEach(d => { if (m(d.title)) out.push({ label: d.title, kind: 'dock', path: () => [d.go()] }); });
    procs().filter(p => m(p.name) || String(p.pid) === q).slice(0, 8).forEach(p => out.push({ label: p.name + ' (PID ' + p.pid + ')', kind: 'process', path: () => [cpuM(), procsF(), procF(p.pid)] }));
    arr(slow().fs).filter(v => m(v.mount)).forEach(v => out.push({ label: 'Volume ' + v.mount, kind: 'volume', path: () => [diskM(), volsF(), volF(v)] }));
    arr(fast().net).filter(n => m(n.iface)).forEach(n => out.push({ label: 'Adapter ' + n.iface, kind: 'adapter', path: () => [netM(), adaptersF(), adapterF(n.iface)] }));
    return out.slice(0, 14);
  }
  return { models, docks, root, search, sensors, frames: { cpuM, memM, diskM, netM, procF } };
}
