'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const INVOKE = new Set(['sys:snapshot', 'sys:need', 'scan:start', 'scan:cancel', 'action:list', 'action:preview', 'action:run',
  'action:undo', 'action:log', 'settings:get', 'settings:set', 'win:mini', 'win:expand', 'win:clickthrough', 'win:miniMenu',
  'win:quit', 'fs:reveal', 'net:ping', 'net:dnstest', 'net:rdns', 'smart:record', 'smart:history', 'data:clear', 'app:export', 'update:check', 'app:info']);
const ON = new Set(['sys:tick', 'alert:fired', 'scan:progress', 'scan:done', 'settings:changed', 'control:locked']);
contextBridge.exposeInMainWorld('holo', {
  invoke: (ch, payload) => INVOKE.has(ch) ? ipcRenderer.invoke(ch, payload) : Promise.reject(new Error('blocked channel: ' + ch)),
  on: (ch, fn) => {
    if (!ON.has(ch)) return () => {};
    const h = (_e, d) => fn(d);
    ipcRenderer.on(ch, h);
    return () => ipcRenderer.removeListener(ch, h);
  }
});
