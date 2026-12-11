const test = require('node:test');
const assert = require('node:assert/strict');
const actions = require('../electron/actions');

test('catalogue entries are well-formed', () => {
  const l = actions.list(); assert.ok(l.length >= 18);
  l.forEach(a => { assert.ok(a.id && a.title && Array.isArray(a.platforms), a.id); });
});
test('elevation rejects shell metacharacters, spaces and quotes', () => {
  for (const bad of ['a b', 'x;rm', "x'y", 'x"y', 'x$(id)', 'x|y', 'x`y`', 'x&y', 'x\\y', '']) assert.throws(() => actions.elevate('systemctl', ['start', bad]), /unsafe/, JSON.stringify(bad));
  assert.doesNotThrow(() => actions.elevate('systemctl', ['start', 'ssh.service']));
});
test('pid validation', async () => {
  for (const bad of [0, -1, 1.5, '12', null, 99999999]) await assert.rejects(actions.run('proc.suspend', { pid: bad }), /invalid pid/);
  await assert.rejects(actions.run('proc.kill', { pid: process.pid }), /refusing/);
});
test('argument validation for service, wifi, power plan, disk and cleanup actions', async () => {
  await assert.rejects(actions.run('svc.control', { name: 'a b', verb: 'start' }), /invalid service/);
  await assert.rejects(actions.run('svc.control', { name: 'ssh', verb: 'explode' }), /invalid verb/);
  await assert.rejects(actions.run('svc.boot', { name: 'ssh; id', mode: 'enable' }), /invalid service/);
  await assert.rejects(actions.run('net.wifi', { state: 'maybe' }), /on or off/);
  await assert.rejects(actions.run('net.wifi', { state: 'on', iface: 'wlan0; id' }), /invalid interface/);
  await assert.rejects(actions.run('proc.priority', { pid: 5, level: 'turbo' }), /invalid level/);
  await assert.rejects(actions.run('disk.clean', { target: '../../etc' }), /unknown cleanup/);
  await assert.rejects(actions.run('disk.eject', { device: '../sda' }), /invalid device|drive letter/);
  await assert.rejects(actions.run('does.not.exist', {}), /unknown action/);
});
test('file.trash refuses system and home locations', () => {
  for (const p of ['/', '/usr', '/etc/passwd', require('os').homedir(), 'relative/path', '/usr/bin/ls']) assert.throws(() => actions.trashable(p), /refusing|invalid|does not exist/, p);
});
test('cleanup preview works and lists temp files', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const t = actions.cleanTargets(); assert.ok(t.temp && t.trash && t.thumbs);
  const pv = await actions.previewClean('temp'); assert.ok(typeof pv.count === 'number' && typeof pv.bytes === 'number');
  assert.ok(fs.existsSync(os.tmpdir()) && path.isAbsolute(os.tmpdir()));
});
test('action log round trip', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'holo-')); actions.setLogDir(dir);
  await assert.rejects(actions.run('svc.control', { name: 'x y', verb: 'start' }));
  await assert.rejects(actions.run('power.plan', { plan: 'bad' }), /invalid plan/);
  assert.ok(Array.isArray(actions.readLog()));
});

test('new actions validate their arguments (startup, audio, brightness, firewall block, fans)', async () => {
  await assert.rejects(actions.run('startup.toggle', { id: '../../etc/passwd', enable: true }), /invalid startup|only your own|invalid/);
  await assert.rejects(actions.run('startup.toggle', { id: 'a.desktop', enable: 'yes' }), /true or false/);
  await assert.rejects(actions.run('audio.volume', { level: 101 }), /0-100/);
  await assert.rejects(actions.run('audio.volume', { level: -1 }), /0-100/);
  await assert.rejects(actions.run('display.brightness', { level: 0 }), /1-100/);
  for (const bad of ['1.2.3', 'x y', '1.2.3.4; id', '', '$(id)']) await assert.rejects(actions.run('net.block', { ip: bad }), /invalid IP/, bad);
  await assert.rejects(actions.run('fan.set', { path: '/sys/class/hwmon/hwmon1/pwm1', value: 100 }), /disabled in Settings/);
  actions.setConfig({ fans: () => true });
  await assert.rejects(actions.run('fan.set', { path: '/etc/passwd', value: 100 }), /invalid fan path/);
  await assert.rejects(actions.run('fan.set', { path: '/sys/class/hwmon/hwmon1/pwm1', value: 300 }), /0-255/);
  await assert.rejects(actions.run('fan.set', { path: '/sys/class/hwmon/hwmon1/pwm1/../../x', value: 1 }), /invalid fan path/);
  actions.setConfig({ fans: () => false });
});
test('startup toggling really edits a user autostart file (Linux) and can be undone', async (t) => {
  if (process.platform !== 'linux') return t.skip('Linux only');
  const fs = require('fs'), os = require('os'), path = require('path'), home = fs.mkdtempSync(path.join(os.tmpdir(), 'home-'));
  const real = os.homedir; os.homedir = () => home;
  try {
    const dir = path.join(home, '.config', 'autostart'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'demo.desktop'), '[Desktop Entry]\nName=Demo\nExec=demo\n');
    const r = await actions.run('startup.toggle', { id: 'demo.desktop', enable: false });
    assert.match(fs.readFileSync(path.join(dir, 'demo.desktop'), 'utf8'), /Hidden=true/); assert.ok(r.undoable);
    await actions.run('startup.toggle', { id: 'demo.desktop', enable: true });
    assert.doesNotMatch(fs.readFileSync(path.join(dir, 'demo.desktop'), 'utf8'), /Hidden=true/);
  } finally { os.homedir = real; }
});
test('extra protected process names are honoured', async (t) => {
  if (process.platform === 'win32') return t.skip('needs /proc or ps');
  const { spawn } = require('child_process'); const c = spawn('sleep', ['30']);
  try {
    actions.setConfig({ protectedExtra: () => 'sleep' });
    await assert.rejects(actions.run('proc.kill', { pid: c.pid }), /protected/);
    actions.setConfig({ protectedExtra: () => '' }); await actions.run('proc.kill', { pid: c.pid });
    await new Promise(r => setTimeout(r, 300)); assert.ok(c.killed || c.exitCode !== null || c.signalCode);
  } finally { try { c.kill('SIGKILL'); } catch {} }
});
