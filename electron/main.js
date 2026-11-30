const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, nativeImage, utilityProcess, session } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const DEV = !!process.env.HOLO_DEV;
if (!app.requestSingleInstanceLock()) app.quit();

let main, mini, tray, worker, quitting = false;
const last = {};
const sfile = () => path.join(app.getPath('userData'), 'settings.json');
const defaults = { runAtLogin: false, startMini: false, closeToMini: true, opacity: 1, hotkey: 'CommandOrControl+Alt+M' };
let settings = { ...defaults };
const save = () => fs.writeFileSync(sfile(), JSON.stringify(settings));

function applyLogin() {
  if (process.platform === 'linux') {
    const f = path.join(os.homedir(), '.config', 'autostart', 'holocore.desktop');
    if (!settings.runAtLogin) return fs.rmSync(f, { force: true });
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const exec = process.env.APPIMAGE || process.execPath;
    fs.writeFileSync(f, `[Desktop Entry]\nType=Application\nName=HoloCore\nExec="${exec}"${settings.startMini ? ' --mini' : ''}\nX-GNOME-Autostart-enabled=true\n`);
  } else {
    app.setLoginItemSettings({ openAtLogin: settings.runAtLogin, args: settings.startMini ? ['--mini'] : [] });
  }
}

function makeWindow(opts, file) {
  const w = new BrowserWindow({
    ...opts, show: false, backgroundColor: opts.transparent ? '#00000000' : '#02070d',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  if (DEV) w.loadURL('http://localhost:5173/' + file);
  else w.loadFile(path.join(__dirname, '..', 'renderer', 'dist', file));
  return w;
}
const setMode = (mode) => worker?.postMessage({ type: 'mode', mode });
function showMini() { main.hide(); mini.setOpacity(settings.opacity); mini.show(); setMode('mini'); }
function showMain() { mini.hide(); main.show(); main.focus(); setMode('full'); }
const toggle = () => (main.isVisible() ? showMini() : showMain());

function startWorker() {
  worker = utilityProcess.fork(path.join(__dirname, 'worker', 'poller.js'));
  worker.on('message', (m) => {
    Object.assign(last, m);
    for (const w of [main, mini]) if (w && !w.isDestroyed() && w.isVisible()) w.webContents.send('sys:tick', m);
  });
}

app.whenReady().then(() => {
  try { settings = { ...defaults, ...JSON.parse(fs.readFileSync(sfile())) }; } catch {}
  if (!DEV) {
    session.defaultSession.webRequest.onHeadersReceived((d, cb) =>
      cb({ responseHeaders: { ...d.responseHeaders, 'Content-Security-Policy': ["default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:"] } }));
  }
  main = makeWindow({ width: 1280, height: 800, minWidth: 900, minHeight: 600, title: 'HoloCore' }, 'index.html');
  mini = makeWindow({ width: 220, height: 110, frame: false, alwaysOnTop: true, transparent: true, resizable: false, skipTaskbar: true }, 'mini.html');
  main.on('close', (e) => { if (!quitting && settings.closeToMini) { e.preventDefault(); showMini(); } });
  main.on('minimize', () => setMode('hidden'));
  startWorker();

  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, '..', 'resources', 'icons', 'tray.png')));
  tray.setToolTip('HoloCore');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open', click: showMain }, { label: 'Mini mode', click: showMini },
    { label: 'Pause monitoring', type: 'checkbox', click: (i) => worker.postMessage({ type: 'pause', value: i.checked }) },
    { type: 'separator' }, { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', toggle);
  globalShortcut.register(settings.hotkey, toggle);

  ipcMain.handle('settings:get', () => settings);
  ipcMain.handle('settings:set', (_e, patch) => {
    for (const [k, v] of Object.entries(patch || {})) if (k in defaults && typeof v === typeof defaults[k] && k !== 'hotkey') settings[k] = v;
    save(); applyLogin(); return settings;
  });
  ipcMain.handle('win:mini', showMini);
  ipcMain.handle('win:main', showMain);
  ipcMain.handle('sys:snapshot', () => last);
  ipcMain.handle('sys:pause', (_e, v) => worker.postMessage({ type: 'pause', value: !!v }));

  if (process.argv.includes('--mini') || settings.startMini) showMini(); else showMain();
});
app.on('second-instance', () => main && showMain());
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => {});
