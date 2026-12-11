'use strict';
// All renderer -> main requests go through here. Every payload is validated.
const { ipcMain, shell, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const dns = require('dns');
const S = require('./settings');
const actions = require('./actions');

const isStr = (v, max = 512) => typeof v === 'string' && v.length > 0 && v.length <= max;
const isPlain = v => v && typeof v === 'object' && !Array.isArray(v);
const absPath = v => isStr(v, 4096) && path.isAbsolute(v) && fs.existsSync(v);
const HOST = /^[A-Za-z0-9.:-]{1,253}$/;
const SNAPS = new Set(['history', 'procIO', 'swapUsers', 'svcDetail', 'fans', 'fwRules', 'cpuInfo', 'memLayout', 'diskLayout', 'blockDevices', 'ifaces', 'gateway', 'dns', 'osInfo', 'devices', 'wifiNets', 'services', 'firewall', 'startup', 'smart', 'procDetail']);

function register(ctx) {
  const { worker } = ctx;
  const h = (ch, fn) => ipcMain.handle(ch, async (_e, payload) => fn(payload));

  h('sys:snapshot', p => {
    if (!isPlain(p) || !SNAPS.has(p.name)) throw new Error('bad snapshot request');
    return worker.request(p.name, isPlain(p.args) ? p.args : {});
  });
  h('sys:need', p => { worker.need(Array.isArray(p && p.topics) ? p.topics.filter(x => isStr(x)) : []); return true; });

  h('scan:start', p => {
    if (!isPlain(p) || !['folder', 'largest', 'dupes'].includes(p.kind) || !isStr(p.id, 64) || !absPath(p.path)) throw new Error('bad scan request');
    worker.scan(p.id, p.kind, p.path); return true;
  });
  h('scan:cancel', p => { if (isPlain(p) && isStr(p.id, 64)) worker.cancel(p.id); return true; });

  h('action:list', () => actions.list());
  h('action:log', () => actions.readLog(200));
  h('action:preview', async p => {
    if (!isPlain(p) || p.id !== 'disk.clean' || !isPlain(p.args)) throw new Error('bad preview request');
    const r = await actions.previewClean(p.args.target);
    return { name: r.name, count: r.count, bytes: r.bytes, sample: r.sample, note: r.note };
  });
  h('action:run', async p => {
    if (!isPlain(p) || !isStr(p.id, 64)) throw new Error('bad action request');
    if (!S.get('control')) return { ok: false, error: 'Control mode is off. Enable it in Settings.' };
    ctx.touchControl();
    try { return await actions.run(p.id, isPlain(p.args) ? p.args : {}); } catch (e) { return { ok: false, error: e.message }; }
  });
  h('action:undo', async p => {
    if (!S.get('control')) return { ok: false, error: 'Control mode is off. Enable it in Settings.' };
    ctx.touchControl();
    try { return await actions.undo(Number(p && p.logId)); } catch (e) { return { ok: false, error: e.message }; }
  });

  h('settings:get', () => S.all());
  h('settings:set', p => {
    if (!isPlain(p) || !S.valid(p.k, p.v)) throw new Error('invalid setting');
    S.set(p.k, p.v);
    if (p.k === 'control' && p.v) ctx.touchControl();
    ctx.onSetting(p.k, p.v);
    return S.all();
  });

  h('win:mini', () => ctx.toggleMini());
  h('win:expand', () => ctx.expand());
  h('win:clickthrough', () => ctx.toggleClickThrough());
  h('win:miniMenu', () => ctx.miniMenu());
  h('win:quit', () => ctx.quit());
  h('fs:reveal', p => { if (!isPlain(p) || !absPath(p.path)) throw new Error('bad path'); shell.showItemInFolder(p.path); return true; });

  h('net:ping', async p => {
    if (!isPlain(p) || !isStr(p.host, 253)) throw new Error('bad host');
    let host = p.host;
    if (host === 'gateway') host = await worker.request('gateway', {}).catch(() => '');
    if (!HOST.test(host || '')) throw new Error('no valid ping target (gateway unknown)');
    return worker.request('latency', { host }, 20000);
  });
  h('net:dnstest', async p => {
    if (!S.get('dnsLookups')) throw new Error('DNS lookups are disabled. Enable them in Settings › Privacy.');
    if (!isPlain(p) || !HOST.test(p.host || '')) throw new Error('bad host');
    const t = Date.now(); const r = await dns.promises.lookup(p.host);
    return { host: p.host, address: r.address, ms: Date.now() - t };
  });
  /* SMART attribute history (sampled at most hourly) */
  const sf = path.join(ctx.dataDir, 'smart-history.json');
  const sload = () => { try { return JSON.parse(fs.readFileSync(sf, 'utf8')); } catch { return {}; } };
  h('smart:record', p => {
    if (!isPlain(p) || !isStr(p.device, 80) || !Array.isArray(p.attrs) || p.attrs.length > 300) return false;
    const db = sload(), d = db[p.device] || (db[p.device] = {}), now = Date.now();
    for (const a of p.attrs) {
      if (!Number.isFinite(a.id) || !Number.isFinite(a.value)) continue;
      const arr = d[a.id] || (d[a.id] = []);
      if (!arr.length || now - arr[arr.length - 1].ts > 3600000) { arr.push({ ts: now, value: a.value }); if (arr.length > 500) arr.shift(); }
    }
    try { fs.writeFileSync(sf, JSON.stringify(db)); } catch {}
    return true;
  });
  h('smart:history', p => { if (!isPlain(p) || !isStr(p.device, 80)) return []; const db = sload(); return ((db[p.device] || {})[p.id] || []); });
  h('data:clear', () => {
    worker.post({ cmd: 'histclear' });
    for (const f of [sf, path.join(ctx.dataDir, 'actions.log'), path.join(ctx.dataDir, 'history.json')]) { try { fs.unlinkSync(f); } catch {} }
    return true;
  });
  h('app:export', async p => {
    if (!isPlain(p)) throw new Error('bad report');
    const json = JSON.stringify(p, null, 2);
    if (json.length > 5e6) throw new Error('report too large');
    const r = await dialog.showSaveDialog({ defaultPath: 'holocore-report.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return { saved: false };
    fs.writeFileSync(r.filePath, json); return { saved: true, path: r.filePath };
  });
  h('update:check', () => ctx.checkUpdates());
  h('net:rdns', async p => {
    if (!S.get('dnsLookups')) throw new Error('DNS lookups are disabled. Enable them in Settings.');
    if (!isPlain(p) || !/^[0-9a-fA-F:.]{2,45}$/.test(p.ip || '')) throw new Error('bad address');
    const names = await dns.promises.reverse(p.ip).catch(() => []);
    return { ip: p.ip, names };
  });
  h('app:info', () => ({ platform: process.platform, version: ctx.version, packaged: ctx.packaged, home: require('os').homedir() }));
}
module.exports = { register };
