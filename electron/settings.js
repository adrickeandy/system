'use strict';
const fs = require('fs');
const path = require('path');

const DEF = {
  theme: '#39ff7a', reduceMotion: false,
  startup: false, startMini: false, startDelay: 0,
  closeToMini: true, miniLayout: 'rings', miniOpacity: 90, miniCorner: 'br', miniPos: null,
  control: false, autoLockMin: 10,
  privacy: true, pingHost: '', dnsLookups: false,
  hotkey: 'CommandOrControl+Alt+M',
  plainMode: false, tempUnit: 'C', byteUnits: 'iec',
  historyOn: true, historyDays: 30, pollSec: 1,
  notifications: true, alertCpu: 90, alertMem: 90, alertDisk: 90, alertTemp: 85, alertBatt: 15, alertCooldownMin: 1,
  protectedExtra: '', autoUpdate: true, experimentalFans: false
};
// keys the renderer is allowed to change
const PUB = Object.keys(DEF).filter(k => k !== 'miniPos');

let file = null, data = { ...DEF }, timer = null;

function init(dir) {
  file = path.join(dir, 'settings.json');
  try { data = { ...DEF, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { data = { ...DEF }; }
}
function save() {
  clearTimeout(timer);
  timer = setTimeout(() => { try { fs.writeFileSync(file, JSON.stringify(data, null, 2)); } catch {} }, 300);
}
const get = k => data[k];
const all = () => ({ ...data });
function set(k, v) { data[k] = v; save(); }
// validate a value coming from the renderer against the default's type
function valid(k, v) {
  if (!PUB.includes(k)) return false;
  const d = DEF[k];
  if (typeof v !== typeof d) return false;
  if (typeof v === 'string' && v.length > 200) return false;
  if (k === 'miniLayout') return ['rings', 'ticker', 'graph'].includes(v);
  if (k === 'miniCorner') return ['tl', 'tr', 'bl', 'br'].includes(v);
  if (k === 'theme') return /^#[0-9a-fA-F]{6}$/.test(v);
  if (k === 'miniOpacity') return v >= 30 && v <= 100;
  if (k === 'startDelay') return v >= 0 && v <= 600;
  if (k === 'autoLockMin') return v >= 1 && v <= 240;
  if (k === 'tempUnit') return ['C', 'F'].includes(v);
  if (k === 'byteUnits') return ['iec', 'si'].includes(v);
  if (k === 'historyDays') return Number.isInteger(v) && v >= 1 && v <= 365;
  if (k === 'pollSec') return [1, 2, 5].includes(v);
  if (k === 'alertTemp') return v >= 30 && v <= 120;
  if (['alertCpu', 'alertMem', 'alertDisk', 'alertBatt'].includes(k)) return v >= 1 && v <= 100;
  if (k === 'alertCooldownMin') return v >= 1 && v <= 120;
  if (k === 'protectedExtra') return /^[A-Za-z0-9_.,\- ]{0,200}$/.test(v);
  if (k === 'pingHost') return v === '' || /^[A-Za-z0-9.:-]{1,253}$/.test(v);
  return true;
}
module.exports = { init, get, set, all, valid, DEF, PUB };
