const { contextBridge, ipcRenderer } = require('electron');
const INVOKE = new Set(['settings:get', 'settings:set', 'win:mini', 'win:main', 'sys:snapshot', 'sys:pause']);
contextBridge.exposeInMainWorld('holo', {
  invoke: (ch, ...a) => (INVOKE.has(ch) ? ipcRenderer.invoke(ch, ...a) : Promise.reject(new Error('blocked channel'))),
  onTick: (cb) => {
    const h = (_e, m) => cb(m);
    ipcRenderer.on('sys:tick', h);
    return () => ipcRenderer.removeListener('sys:tick', h);
  },
});
