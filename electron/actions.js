'use strict';
// Control-mode action catalogue. Only actions listed here can ever run. Arguments are validated and passed
// as argument arrays (never through a shell string).
const { execFile } = require('child_process');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const P = process.platform;

const SAFE = /^[A-Za-z0-9_.@:=\/-]{1,128}$/;        // no spaces, quotes, backslashes, shell metacharacters
const NAME = /^[A-Za-z0-9_.@-]{1,80}$/;
const isInt = (v, min = 1, max = 4194304) => Number.isInteger(v) && v >= min && v <= max;
const PROTECTED = new Set(['system', 'system idle process', 'registry', 'smss', 'smss.exe', 'csrss', 'csrss.exe', 'wininit', 'wininit.exe',
  'services', 'services.exe', 'lsass', 'lsass.exe', 'winlogon', 'winlogon.exe', 'init', 'systemd', 'launchd', 'kernel_task', 'kthreadd', 'loginwindow']);

let cfg = { protectedExtra: () => '', fans: () => false };
const setConfig = c => { cfg = { ...cfg, ...c }; };
const extraProtected = () => String(cfg.protectedExtra() || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
let logDir = os.tmpdir(), counter = 0;
const setLogDir = d => { logDir = d; };
const logFile = () => path.join(logDir, 'actions.log');
function logEntry(e) { try { fs.appendFileSync(logFile(), JSON.stringify(e) + '\n'); } catch {} }
function readLog(n = 200) {
  try { return fs.readFileSync(logFile(), 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)).slice(-n).reverse(); } catch { return []; }
}

function exec(file, args, o = {}) {
  return new Promise(res => {
    const c = execFile(file, args, { timeout: o.timeout || 30000, windowsHide: true }, (e, so, se) =>
      res({ ok: !e, code: e ? e.code : 0, out: String(so || '').trim().slice(0, 2000), err: String(se || (e && e.message) || '').trim().slice(0, 500) }));
    if (o.input && c.stdin) c.stdin.end(o.input);
  });
}

// Build the command that asks the OS for administrator approval for exactly one command.
function elevate(cmd, args) {
  if (![cmd, ...args].every(a => SAFE.test(a))) throw new Error('unsafe argument rejected');
  if (P === 'win32') {
    const q = s => `'${s}'`;
    return ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `Start-Process -FilePath ${q(cmd)} ${args.length ? '-ArgumentList ' + args.map(q).join(',') : ''} -Verb RunAs -Wait -WindowStyle Hidden`]];
  }
  if (P === 'darwin') return ['osascript', ['-e', `do shell script "${[cmd, ...args].join(' ')}" with administrator privileges`]];
  return ['pkexec', [cmd, ...args]];
}
async function runAdmin(cmd, args, o) {
  const [f, a] = elevate(cmd, args);
  const r = await exec(f, a, { timeout: 120000, ...o });
  if (!r.ok) throw new Error(r.err || 'administrator action failed or was cancelled');
  return r;
}

function helpers() {
  try { const { app } = require('electron'); if (app && app.isPackaged) return path.join(process.resourcesPath, 'helpers'); } catch {}
  return path.join(__dirname, '..', 'resources', 'helpers');
}

function procName(pid) {
  return new Promise(r => {
    if (P === 'linux') return fsp.readFile(`/proc/${pid}/comm`, 'utf8').then(s => r(s.trim()), () => r(''));
    const [c, a] = P === 'win32' ? ['powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${pid}).ProcessName`]] : ['ps', ['-p', String(pid), '-o', 'comm=']];
    execFile(c, a, { timeout: 5000, windowsHide: true }, (e, o) => r(e ? '' : String(o).trim().split('/').pop()));
  });
}

async function dirSize(p, cap = 300000) {
  let size = 0, n = 0; const st = [p];
  while (st.length && n < cap) {
    const d = st.pop();
    let ents = [];
    try { ents = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      n++; const f = path.join(d, e.name);
      try { if (e.isSymbolicLink()) continue; if (e.isDirectory()) st.push(f); else size += (await fsp.lstat(f)).size; } catch {}
    }
  }
  return size;
}

const cleanTargets = () => ({
  temp: { name: 'Temporary files (older than 24 h)', dirs: [os.tmpdir()], olderMs: 864e5 },
  thumbs: { name: 'Thumbnail cache', dirs: P === 'linux' ? [path.join(os.homedir(), '.cache', 'thumbnails')] : [], olderMs: 0 },
  trash: { name: P === 'win32' ? 'Recycle Bin' : 'Trash', dirs: P === 'linux' ? [path.join(os.homedir(), '.local', 'share', 'Trash', 'files')] : P === 'darwin' ? [path.join(os.homedir(), '.Trash')] : [], olderMs: 0, recycle: P === 'win32' }
});
async function previewClean(target) {
  const t = cleanTargets()[target];
  if (!t) throw new Error('unknown cleanup target');
  const entries = []; let bytes = 0;
  for (const d of t.dirs) {
    let ents = [];
    try { ents = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      const f = path.join(d, e.name);
      try {
        const s = await fsp.lstat(f);
        if (t.olderMs && Date.now() - s.mtimeMs < t.olderMs) continue;
        const size = e.isDirectory() ? await dirSize(f, 50000) : s.size;
        entries.push({ path: f, size }); bytes += size;
      } catch {}
    }
  }
  entries.sort((a, b) => b.size - a.size);
  return { name: t.name, count: entries.length, bytes, sample: entries.slice(0, 40), entries, note: t.recycle ? 'Size of the Recycle Bin is not previewed on Windows.' : '' };
}

const CAT = {};
const def = (id, o) => { CAT[id] = { id, risk: 'L', admin: false, typed: false, platforms: ['win32', 'linux', 'darwin'], ...o }; };
const pidv = a => { if (!isInt(a.pid)) throw new Error('invalid pid'); if (a.pid === process.pid) throw new Error('refusing to act on HoloCore itself'); };

def('proc.kill', {
  title: 'Terminate process', desc: 'Ends the process. Unsaved work inside it is lost.', risk: 'M', validate: pidv,
  async run(a) {
    const n = (await procName(a.pid)).toLowerCase();
    if (PROTECTED.has(n) || extraProtected().includes(n)) throw new Error(`"${n}" is a protected system process`);
    try { process.kill(a.pid, 'SIGTERM'); } catch (e) { throw new Error(e.code === 'EPERM' ? 'permission denied (process belongs to another user or the system)' : e.message); }
    setTimeout(() => { try { process.kill(a.pid, 0); process.kill(a.pid, 'SIGKILL'); } catch {} }, 3000);
    return { message: `Terminate signal sent to PID ${a.pid}` };
  }
});
def('proc.suspend', {
  title: 'Suspend process', desc: 'Freezes the process until it is resumed.', validate: pidv,
  async run(a) {
    if (P === 'win32') {
      const r = await exec('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(helpers(), 'proc-suspend.ps1'), '-ProcId', String(a.pid)]);
      if (!r.ok) throw new Error(r.err || 'suspend failed');
    } else process.kill(a.pid, 'SIGSTOP');
    return { message: `PID ${a.pid} suspended`, undo: { id: 'proc.resume', args: { pid: a.pid } } };
  }
});
def('proc.resume', {
  title: 'Resume process', desc: 'Continues a suspended process.', validate: pidv,
  async run(a) {
    if (P === 'win32') {
      const r = await exec('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(helpers(), 'proc-suspend.ps1'), '-ProcId', String(a.pid), '-Resume']);
      if (!r.ok) throw new Error(r.err || 'resume failed');
    } else process.kill(a.pid, 'SIGCONT');
    return { message: `PID ${a.pid} resumed`, undo: { id: 'proc.suspend', args: { pid: a.pid } } };
  }
});
const LV = { low: 19, normal: 0, high: -10 };
def('proc.priority', {
  title: 'Change process priority', desc: 'Sets the scheduling priority (low / normal / high). Raising priority may need administrator rights.',
  validate: a => { pidv(a); if (!(a.level in LV)) throw new Error('invalid level'); },
  async run(a) {
    let prev = 0; try { prev = os.getPriority(a.pid); } catch {}
    try { os.setPriority(a.pid, LV[a.level]); } catch (e) { throw new Error('could not change priority: ' + e.message + (P !== 'win32' ? ' (raising priority needs root)' : '')); }
    return { message: `PID ${a.pid} priority set to ${a.level}`, undo: { id: 'proc.priority', args: { pid: a.pid, level: prev >= 10 ? 'low' : prev < -5 ? 'high' : 'normal' } } };
  }
});

const PWR = {
  shutdown: { win32: ['shutdown', ['/s', '/t', '0']], linux: ['systemctl', ['poweroff']], darwin: ['osascript', ['-e', 'tell app "System Events" to shut down']] },
  restart: { win32: ['shutdown', ['/r', '/t', '0']], linux: ['systemctl', ['reboot']], darwin: ['osascript', ['-e', 'tell app "System Events" to restart']] },
  sleep: { win32: ['rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0']], linux: ['systemctl', ['suspend']], darwin: ['pmset', ['sleepnow']] },
  hibernate: { win32: ['shutdown', ['/h']], linux: ['systemctl', ['hibernate']] },
  lock: { win32: ['rundll32.exe', ['user32.dll,LockWorkStation']], linux: ['loginctl', ['lock-session']], darwin: ['pmset', ['displaysleepnow']] }
};
for (const v of Object.keys(PWR)) {
  def('power.' + v, {
    title: v[0].toUpperCase() + v.slice(1) + ' the computer', desc: `Requests "${v}" from the operating system.`, risk: v === 'shutdown' || v === 'restart' ? 'H' : 'M', typed: v === 'shutdown' || v === 'restart',
    platforms: Object.keys(PWR[v]),
    async run() { const c = PWR[v][P]; const r = await exec(c[0], c[1]); if (!r.ok) throw new Error(r.err || v + ' failed'); return { message: v + ' requested' }; }
  });
}
def('power.plan', {
  title: 'Set power plan', desc: 'Switches between power saver, balanced and performance.', platforms: ['win32', 'linux'],
  validate: a => { if (!['saver', 'balanced', 'performance'].includes(a.plan)) throw new Error('invalid plan'); },
  async run(a) {
    const c = P === 'win32' ? ['powercfg', ['/setactive', { saver: 'SCHEME_MAX', balanced: 'SCHEME_BALANCED', performance: 'SCHEME_MIN' }[a.plan]]]
      : ['powerprofilesctl', ['set', { saver: 'power-saver', balanced: 'balanced', performance: 'performance' }[a.plan]]];
    const r = await exec(c[0], c[1]); if (!r.ok) throw new Error(r.err || 'failed');
    return { message: 'Power plan: ' + a.plan };
  }
});

def('net.flushdns', {
  title: 'Flush DNS cache', desc: 'Clears the operating system DNS resolver cache.', admin: true,
  async run() {
    const c = P === 'win32' ? ['ipconfig', ['/flushdns']] : P === 'darwin' ? ['dscacheutil', ['-flushcache']] : ['resolvectl', ['flush-caches']];
    await runAdmin(c[0], c[1]); return { message: 'DNS cache flushed' };
  }
});
def('net.wifi', {
  title: 'Turn Wi-Fi on or off', desc: 'Enables or disables the Wi-Fi radio / adapter.', risk: 'M', admin: P === 'win32',
  validate: a => { if (!['on', 'off'].includes(a.state)) throw new Error('state must be on or off'); if (a.iface && !/^[A-Za-z0-9_-]{1,30}$/.test(a.iface)) throw new Error('invalid interface name'); },
  async run(a) {
    const opp = a.state === 'on' ? 'off' : 'on';
    if (P === 'win32') await runAdmin('netsh', ['interface', 'set', 'interface', 'name=' + (a.iface || 'Wi-Fi'), 'admin=' + (a.state === 'on' ? 'enabled' : 'disabled')]);
    else if (P === 'darwin') { const r = await exec('networksetup', ['-setairportpower', a.iface || 'en0', a.state]); if (!r.ok) throw new Error(r.err); }
    else { const r = await exec('nmcli', ['radio', 'wifi', a.state]); if (!r.ok) throw new Error(r.err || 'nmcli failed'); }
    return { message: 'Wi-Fi ' + a.state, undo: { id: 'net.wifi', args: { state: opp, iface: a.iface } } };
  }
});

def('disk.eject', {
  title: 'Eject removable drive', desc: 'Safely unmounts and powers off a removable drive.',
  validate: a => {
    if (P === 'win32') { if (!/^[A-Za-z]:$/.test(a.mount || '')) throw new Error('drive letter required, e.g. E:'); }
    else if (!/^[a-z0-9]{2,20}$/.test(a.device || '')) throw new Error('invalid device name');
  },
  async run(a) {
    if (P === 'win32') {
      const r = await exec('powershell.exe', ['-NoProfile', '-Command', `(New-Object -ComObject Shell.Application).Namespace(17).ParseName('${a.mount.toUpperCase()}').InvokeVerb('Eject')`]);
      if (!r.ok) throw new Error(r.err || 'eject failed');
    } else if (P === 'darwin') {
      const whole = (a.device.match(/^disk\d+/) || [a.device])[0];
      const r = await exec('diskutil', ['eject', '/dev/' + whole]); if (!r.ok) throw new Error(r.err);
    } else {
      const u = await exec('udisksctl', ['unmount', '-b', '/dev/' + a.device]); if (!u.ok) throw new Error(u.err || 'unmount failed');
      await exec('udisksctl', ['power-off', '-b', '/dev/' + a.device.replace(/\d+$/, '')]);
    }
    return { message: 'Eject requested for ' + (a.mount || a.device) };
  }
});
def('disk.clean', {
  title: 'Clean files', desc: 'Deletes the files listed in the preview. Temporary files and caches cannot be restored.', risk: 'M',
  validate: a => { if (!cleanTargets()[a.target]) throw new Error('unknown cleanup target'); },
  async run(a) {
    const t = cleanTargets()[a.target];
    if (t.recycle) { const r = await exec('powershell.exe', ['-NoProfile', '-Command', 'Clear-RecycleBin -Force -ErrorAction SilentlyContinue']); return { message: r.ok ? 'Recycle Bin emptied' : 'Could not empty Recycle Bin: ' + r.err }; }
    const pv = await previewClean(a.target); let done = 0, freed = 0;
    for (const e of pv.entries) { try { await fsp.rm(e.path, { recursive: true, force: true }); done++; freed += e.size; } catch {} }
    return { message: `Removed ${done} of ${pv.count} items (${(freed / 1048576).toFixed(1)} MB)` };
  }
});
const SYSTEM_DIRS = ['/usr', '/bin', '/sbin', '/etc', '/boot', '/sys', '/proc', '/dev', '/lib', '/var', 'c:\\windows', 'c:\\program files', 'c:\\program files (x86)'];
function trashable(p) {
  if (typeof p !== 'string' || !path.isAbsolute(p) || p.length < 5) throw new Error('invalid path');
  const r = path.resolve(p), low = r.toLowerCase();
  if (path.dirname(r) === r || low === os.homedir().toLowerCase()) throw new Error('refusing to touch a root or home folder');
  if (SYSTEM_DIRS.some(d => low === d || low.startsWith(d + path.sep))) throw new Error('refusing to touch a system folder');
  if (!fs.existsSync(r)) throw new Error('path does not exist');
  return r;
}
def('file.trash', {
  title: 'Move file to trash', desc: 'Moves the file or folder to the system trash (restorable).', risk: 'M',
  validate: a => { trashable(a.path); },
  async run(a) { const { shell } = require('electron'); await shell.trashItem(trashable(a.path)); return { message: 'Moved to trash: ' + path.basename(a.path) }; }
});

def('svc.control', {
  title: 'Start / stop service', desc: 'Starts, stops or restarts a system service. Needs administrator approval.', risk: 'M', admin: true, platforms: ['win32', 'linux'],
  validate: a => { if (!NAME.test(a.name || '')) throw new Error('invalid service name'); if (!['start', 'stop', 'restart'].includes(a.verb)) throw new Error('invalid verb'); if (P === 'win32' && a.verb === 'restart') throw new Error('restart is not supported on Windows; use stop then start'); },
  async run(a) {
    await runAdmin(P === 'win32' ? 'sc' : 'systemctl', [a.verb, a.name]);
    return { message: `Service ${a.name}: ${a.verb}`, undo: a.verb === 'restart' ? null : { id: 'svc.control', args: { name: a.name, verb: a.verb === 'start' ? 'stop' : 'start' } } };
  }
});
def('svc.boot', {
  title: 'Enable / disable service at boot', desc: 'Changes whether a service starts automatically. Needs administrator approval.', risk: 'M', admin: true, platforms: ['win32', 'linux'],
  validate: a => { if (!NAME.test(a.name || '')) throw new Error('invalid service name'); if (!['enable', 'disable'].includes(a.mode)) throw new Error('invalid mode'); },
  async run(a) {
    if (P === 'win32') await runAdmin('sc', ['config', a.name, 'start=', a.mode === 'enable' ? 'auto' : 'disabled']);
    else await runAdmin('systemctl', [a.mode, a.name]);
    return { message: `Service ${a.name}: ${a.mode}d at boot`, undo: { id: 'svc.boot', args: { name: a.name, mode: a.mode === 'enable' ? 'disable' : 'enable' } } };
  }
});
def('mem.dropcaches', {
  title: 'Drop filesystem caches', desc: 'Frees cached memory (Linux). Performance may dip briefly while caches refill.', admin: true, platforms: ['linux'],
  async run() { await exec('sync', []); await runAdmin('tee', ['/proc/sys/vm/drop_caches'], { input: '3\n' }); return { message: 'Caches dropped' }; }
});

const IPRE = /^(\d{1,3}\.){3}\d{1,3}$|^[0-9a-fA-F:]{2,39}$/;
const DESK = /^[A-Za-z0-9_.@-]+\.desktop$/;
const setHidden = (t, hidden) => {
  const L = t.split('\n').filter(l => !/^Hidden=/.test(l));
  if (hidden) { const i = L.findIndex(l => l.trim() === '[Desktop Entry]'); L.splice(i >= 0 ? i + 1 : 0, 0, 'Hidden=true'); }
  return L.join('\n');
};
def('startup.toggle', {
  title: 'Enable / disable a startup item', desc: 'Turns a program on or off at login without deleting it.',
  validate: a => {
    if (typeof a.enable !== 'boolean') throw new Error('enable must be true or false');
    if (P === 'linux' && !DESK.test(a.id || '')) throw new Error('invalid startup item');
    if (P === 'win32' && !/^[\w .()&-]{1,100}$/.test(a.id || '')) throw new Error('invalid startup item name');
    if (P === 'darwin') { const d = path.join(os.homedir(), 'Library', 'LaunchAgents') + path.sep; if (typeof a.id !== 'string' || !a.id.startsWith(d) || !a.id.endsWith('.plist') || a.id.includes('..')) throw new Error('only your own LaunchAgents can be changed'); }
  },
  async run(a) {
    if (P === 'linux') {
      const dir = path.join(os.homedir(), '.config', 'autostart'), user = path.join(dir, a.id), sys = path.join('/etc/xdg/autostart', a.id);
      const src = fs.existsSync(user) ? user : fs.existsSync(sys) ? sys : null;
      if (!src) throw new Error('startup item not found');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(user, setHidden(fs.readFileSync(src, 'utf8'), !a.enable));
    } else if (P === 'win32') {
      const r = await exec('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(helpers(), 'startup-toggle.ps1'), '-Name', a.id, ...(a.enable ? ['-Enable'] : [])]);
      if (!r.ok) throw new Error(r.err || 'could not change this startup item');
    } else {
      const r = await exec('launchctl', [a.enable ? 'load' : 'unload', '-w', a.id]); if (!r.ok) throw new Error(r.err || 'launchctl failed');
    }
    return { message: `${a.id} ${a.enable ? 'enabled' : 'disabled'} at login`, undo: { id: 'startup.toggle', args: { id: a.id, enable: !a.enable } } };
  }
});
def('audio.volume', {
  title: 'Set speaker volume', desc: 'Sets the master output volume (0 to 100 %).',
  validate: a => { if (!isInt(a.level, 0, 100)) throw new Error('level must be 0-100'); },
  async run(a) {
    if (P === 'win32') { const r = await exec('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(helpers(), 'volume.ps1'), '-Level', String(a.level)]); if (!r.ok) throw new Error(r.err || 'failed'); }
    else if (P === 'darwin') { const r = await exec('osascript', ['-e', 'set volume output volume ' + a.level]); if (!r.ok) throw new Error(r.err); }
    else {
      let r = await exec('wpctl', ['set-volume', '@DEFAULT_AUDIO_SINK@', a.level + '%']);
      if (r.code === 'ENOENT') r = await exec('pactl', ['set-sink-volume', '@DEFAULT_SINK@', a.level + '%']);
      if (!r.ok) throw new Error(r.err || 'no audio tool (wpctl or pactl) available');
    }
    return { message: 'Volume set to ' + a.level + '%' };
  }
});
def('display.brightness', {
  title: 'Set screen brightness', desc: 'Sets the built-in display brightness (laptops).', platforms: ['win32', 'linux'],
  validate: a => { if (!isInt(a.level, 1, 100)) throw new Error('level must be 1-100'); },
  async run(a) {
    const r = P === 'win32'
      ? await exec('powershell.exe', ['-NoProfile', '-Command', `Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{Timeout=1;Brightness=${a.level}}`])
      : await exec('brightnessctl', ['set', a.level + '%']);
    if (!r.ok) throw new Error(r.err || 'brightness control not supported on this display');
    return { message: 'Brightness set to ' + a.level + '%' };
  }
});
def('net.block', {
  title: 'Block / unblock an IP address', desc: 'Adds (or removes) a firewall rule that blocks outgoing traffic to this address. Needs administrator approval.', risk: 'M', admin: true, platforms: ['win32', 'linux'],
  validate: a => { if (!IPRE.test(a.ip || '')) throw new Error('invalid IP address'); if (a.remove !== undefined && typeof a.remove !== 'boolean') throw new Error('remove must be true or false'); },
  async run(a) {
    const name = 'HoloCoreBlock-' + a.ip.replace(/:/g, '_');
    if (P === 'win32') await runAdmin('netsh', a.remove ? ['advfirewall', 'firewall', 'delete', 'rule', 'name=' + name] : ['advfirewall', 'firewall', 'add', 'rule', 'name=' + name, 'dir=out', 'action=block', 'remoteip=' + a.ip]);
    else await runAdmin('ufw', a.remove ? ['delete', 'deny', 'out', 'to', a.ip] : ['deny', 'out', 'to', a.ip]);
    return { message: (a.remove ? 'Unblocked ' : 'Blocked ') + a.ip, undo: { id: 'net.block', args: { ip: a.ip, remove: !a.remove } } };
  }
});
def('fan.set', {
  title: 'Set fan speed (experimental)', desc: 'Writes a PWM value (0-255) to a fan controller. Wrong values can overheat hardware. Requires Settings > Experimental fan control and administrator approval.',
  risk: 'H', typed: true, admin: true, platforms: ['linux'],
  validate: a => { if (!cfg.fans()) throw new Error('Experimental fan control is disabled in Settings'); if (!/^\/sys\/class\/hwmon\/hwmon\d+\/pwm\d+$/.test(a.path || '')) throw new Error('invalid fan path'); if (!isInt(a.value, 0, 255)) throw new Error('value must be 0-255'); },
  async run(a) { await runAdmin('tee', [a.path + '_enable'], { input: '1\n' }); await runAdmin('tee', [a.path], { input: a.value + '\n' }); return { message: 'Fan PWM set to ' + a.value }; }
});

function list() {
  return Object.values(CAT).map(c => ({ id: c.id, title: c.title, desc: c.desc, risk: c.risk, typed: c.typed, admin: !!c.admin, platforms: c.platforms, supported: c.platforms.includes(P), undoable: ['proc.suspend', 'proc.resume', 'proc.priority', 'net.wifi', 'svc.control', 'svc.boot', 'startup.toggle', 'net.block'].includes(c.id) }));
}
async function run(id, args) {
  const d = CAT[id]; args = args || {};
  if (!d) throw new Error('unknown action');
  if (!d.platforms.includes(P)) throw new Error('not supported on this operating system');
  if (d.validate) d.validate(args);
  const entry = { id: Date.now() * 100 + (counter++ % 100), ts: Date.now(), action: id, args };
  try {
    const r = await d.run(args);
    logEntry({ ...entry, ok: true, message: r.message, undo: r.undo || null });
    return { ok: true, message: r.message, logId: entry.id, undoable: !!r.undo };
  } catch (e) { logEntry({ ...entry, ok: false, message: e.message }); throw e; }
}
async function undo(logId) {
  const e = readLog(500).find(x => x.id === logId);
  if (!e || !e.undo) throw new Error('nothing to undo');
  const r = await run(e.undo.id, e.undo.args);
  logEntry({ id: e.id + 1, ts: Date.now(), action: 'undo', args: { of: e.id }, ok: true, message: 'Undid ' + e.action });
  return r;
}
module.exports = { setConfig, trashable, CAT, list, run, undo, readLog, setLogDir, elevate, previewClean, procName, SAFE, cleanTargets };
