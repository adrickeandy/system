'use strict';
const { app, BrowserWindow, Tray, Menu, nativeImage, globalShortcut, Notification, screen, session, utilityProcess } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const S = require('./settings');
const actions = require('./actions');
const { register } = require('./ipc');
const { WorkerClient } = require('./workerClient');

app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
const isDev = !!process.env.HOLO_DEV;
const launchedMini = process.argv.includes('--mini');
let win = null, mini = null, tray = null, worker = null;
let quitting = false, clickThrough = false, lastCtl = Date.now(), paused = false;

const icon = size => nativeImage.createFromPath(path.join(__dirname, '..', 'resources', 'icons', 'icon.png')).resize({ width: size, height: size });
const wp = () => ({ preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false });
const loadPage = (w, f) => isDev ? w.loadURL(`${process.env.HOLO_DEV}/${f}`) : w.loadFile(path.join(__dirname, '..', 'renderer', 'dist', f));
const send = (ch, d) => [win, mini].forEach(w => { if (w && !w.isDestroyed()) w.webContents.send(ch, d); });
const harden = w => {
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', e => e.preventDefault());
};

/* ---------- windows ---------- */
function createMain() {
  win = new BrowserWindow({ width: 1440, height: 900, minWidth: 900, minHeight: 600, backgroundColor: '#020a10', title: 'HoloCore',
    icon: icon(256), autoHideMenuBar: true, show: false, webPreferences: wp() });
  win.setMenuBarVisibility(false);
  harden(win); loadPage(win, 'index.html');
  win.on('close', e => {
    if (quitting) return;
    if (S.get('closeToMini')) { e.preventDefault(); win.hide(); showMini(); }
    else { quitting = true; app.quit(); }
  });
  ['show', 'hide', 'minimize', 'restore'].forEach(ev => win.on(ev, updateMode));
  win.once('ready-to-show', () => { if (!(launchedMini || S.get('startMini'))) win.show(); updateMode(); });
}
function posMini() {
  const sz = mini.getSize(), saved = S.get('miniPos');
  if (saved && screen.getAllDisplays().some(d => saved.x >= d.bounds.x && saved.x < d.bounds.x + d.bounds.width && saved.y >= d.bounds.y && saved.y < d.bounds.y + d.bounds.height)) { mini.setPosition(saved.x, saved.y); return; }
  const wa = screen.getPrimaryDisplay().workArea, c = S.get('miniCorner'), m = 16;
  mini.setPosition(c.includes('l') ? wa.x + m : wa.x + wa.width - sz[0] - m, c.includes('t') ? wa.y + m : wa.y + wa.height - sz[1] - m);
}
function createMini() {
  mini = new BrowserWindow({ width: 240, height: 132, frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true, resizable: false,
    hasShadow: false, show: false, webPreferences: wp() });
  mini.setAlwaysOnTop(true, 'screen-saver');
  mini.setOpacity(S.get('miniOpacity') / 100);
  harden(mini); loadPage(mini, 'mini.html'); posMini();
  mini.on('moved', () => { const [x, y] = mini.getPosition(); S.set('miniPos', { x, y }); });
  ['show', 'hide'].forEach(ev => mini.on(ev, updateMode));
}
function showMini() { if (!mini || mini.isDestroyed()) createMini(); mini.showInactive(); updateMode(); }
function toggleMini() { if (mini && !mini.isDestroyed() && mini.isVisible()) { mini.hide(); } else showMini(); return true; }
function expand() { if (win) { win.show(); win.focus(); } if (mini && mini.isVisible()) mini.hide(); return true; }
function toggleClickThrough() {
  clickThrough = !clickThrough;
  if (mini && !mini.isDestroyed()) mini.setIgnoreMouseEvents(clickThrough, { forward: true });
  return clickThrough;
}
function updateMode() {
  if (!worker) return;
  const full = win && !win.isDestroyed() && win.isVisible() && !win.isMinimized();
  const mn = mini && !mini.isDestroyed() && mini.isVisible();
  worker.mode(paused ? 'paused' : full ? 'full' : mn ? 'mini' : 'hidden');
}

/* ---------- tray / menus ---------- */
function buildTray() {
  tray = new Tray(icon(16));
  tray.setToolTip('HoloCore');
  const rebuild = () => tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open HoloCore', click: expand },
    { label: 'Mini mode', click: toggleMini },
    { label: paused ? 'Resume monitoring' : 'Pause monitoring', click: () => { paused = !paused; updateMode(); rebuild(); } },
    { type: 'separator' },
    { label: 'Quit', click: quit }
  ]));
  rebuild();
  tray.on('click', expand);
}
function miniMenu() {
  const set = (k, v) => { S.set(k, v); onSetting(k, v); };
  Menu.buildFromTemplate([
    { label: 'Open HoloCore', click: expand },
    { label: 'Layout', submenu: ['rings', 'ticker', 'graph'].map(l => ({ label: l, type: 'radio', checked: S.get('miniLayout') === l, click: () => set('miniLayout', l) })) },
    { label: 'Opacity', submenu: [100, 80, 60, 40].map(o => ({ label: o + '%', type: 'radio', checked: S.get('miniOpacity') === o, click: () => set('miniOpacity', o) })) },
    { label: 'Click-through (Ctrl/Cmd+Alt+C to undo)', click: toggleClickThrough },
    { type: 'separator' },
    { label: 'Quit', click: quit }
  ]).popup({ window: mini });
  return true;
}
function quit() { quitting = true; app.quit(); return true; }

/* ---------- settings side effects ---------- */
function applyStartup() {
  const on = S.get('startup');
  if (process.platform === 'linux') {
    const dir = path.join(os.homedir(), '.config', 'autostart'), f = path.join(dir, 'holocore.desktop');
    if (on) {
      fs.mkdirSync(dir, { recursive: true });
      const exe = process.env.APPIMAGE || process.execPath;
      fs.writeFileSync(f, `[Desktop Entry]\nType=Application\nName=HoloCore\nExec="${exe}" --mini\nX-GNOME-Autostart-Delay=${S.get('startDelay')}\nTerminal=false\n`);
    } else { try { fs.unlinkSync(f); } catch {} }
  } else {
    app.setLoginItemSettings({ openAtLogin: on, args: ['--mini'] });
  }
}
function bindHotkeys() {
  globalShortcut.unregisterAll();
  try { globalShortcut.register(S.get('hotkey'), toggleMini); } catch {}
  try { globalShortcut.register('CommandOrControl+Alt+C', toggleClickThrough); } catch {}
}
const CFG_KEYS = ['alertCpu', 'alertMem', 'alertDisk', 'alertTemp', 'alertBatt', 'alertCooldownMin', 'pollSec', 'historyOn', 'historyDays'];
function pushCfg() {
  if (!worker) return;
  worker.post({ cmd: 'cfg', cfg: { cpu: S.get('alertCpu'), mem: S.get('alertMem'), disk: S.get('alertDisk'), temp: S.get('alertTemp'), batt: S.get('alertBatt'), cooldownMs: S.get('alertCooldownMin') * 60000 },
    poll: S.get('pollSec'), historyOn: S.get('historyOn'), historyDays: S.get('historyDays') });
}
async function checkUpdates() {
  if (!app.isPackaged) return 'Updates are only available in installed builds.';
  try { const { autoUpdater } = require('electron-updater'); const r = await autoUpdater.checkForUpdates(); return r && r.updateInfo ? 'Latest published version: ' + r.updateInfo.version : 'No update information available'; }
  catch (e) { return 'Update check failed: ' + e.message; }
}
function startUpdater() {
  if (!app.isPackaged || !S.get('autoUpdate')) return;
  try {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.on('update-downloaded', i => { if (Notification.isSupported()) new Notification({ title: 'HoloCore update ready', body: 'Version ' + i.version + ' installs when you quit.' }).show(); });
    autoUpdater.checkForUpdates().catch(() => {});
  } catch {}
}
function onSetting(k, v) {
  if (CFG_KEYS.includes(k)) pushCfg();
  if (k === 'startup' || k === 'startDelay') applyStartup();
  if (k === 'miniOpacity' && mini && !mini.isDestroyed()) mini.setOpacity(v / 100);
  if (k === 'miniCorner') { S.set('miniPos', null); if (mini && !mini.isDestroyed()) posMini(); }
  if (k === 'control' && !v) send('control:locked', true);
  if (k === 'hotkey') bindHotkeys();
  send('settings:changed', S.all());
}

/* ---------- boot ---------- */
app.on('second-instance', expand);
let flushed = false;
app.on('before-quit', e => { quitting = true; if (!flushed && worker) { e.preventDefault(); flushed = true; worker.flush().then(() => app.quit()); } });
app.on('will-quit', () => { globalShortcut.unregisterAll(); if (worker) worker.stop(); });
app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  S.init(app.getPath('userData'));
  actions.setLogDir(app.getPath('userData'));
  actions.setConfig({ protectedExtra: () => S.get('protectedExtra'), fans: () => S.get('experimentalFans') });
  session.defaultSession.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  if (launchedMini && S.get('startDelay') > 0 && process.platform !== 'linux') await new Promise(r => setTimeout(r, S.get('startDelay') * 1000));

  const workerPath = path.join(__dirname, 'worker', 'data.js').replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
  worker = new WorkerClient({
    fork: () => utilityProcess.fork(workerPath),
    onTick: m => {
      send('sys:tick', m);
      if (m.tier === 'fast' && tray) tray.setToolTip(`HoloCore — CPU ${m.d.cpu.pct.toFixed(0)}%  RAM ${(m.d.mem.used / m.d.mem.total * 100).toFixed(0)}%`);
    },
    onAlert: a => { send('alert:fired', a); if (S.get('notifications') && Notification.isSupported()) new Notification({ title: 'HoloCore alert', body: a.msg }).show(); },
    onScan: m => send(m.t === 'scandone' ? 'scan:done' : 'scan:progress', m)
  });

  worker.post({ cmd: 'init', dir: app.getPath('userData') }); pushCfg();
  register({ worker, dataDir: app.getPath('userData'), checkUpdates, version: app.getVersion(), packaged: app.isPackaged, touchControl: () => { lastCtl = Date.now(); },
    onSetting, toggleMini, expand, toggleClickThrough, miniMenu, quit });
  createMain(); createMini(); buildTray(); bindHotkeys(); applyStartup();
  if (process.env.HOLO_SMOKE) require('./smoke')(win, app, mini);
  if (launchedMini || S.get('startMini')) showMini();
  startUpdater();

  // auto-lock Control mode after inactivity
  setInterval(() => {
    if (S.get('control') && Date.now() - lastCtl > S.get('autoLockMin') * 60000) { S.set('control', false); onSetting('control', false); }
  }, 15000);
});
