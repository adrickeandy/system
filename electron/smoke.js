'use strict';
// Developer smoke test: HOLO_SMOKE=1 electron . --no-sandbox   (use xvfb-run on a headless Linux box)
// Drives the real UI: opens a model, drills down, takes screenshots into SMOKE_DIR, prints a JSON report, exits.
const fs = require('fs');
const path = require('path');
module.exports = function smoke(win, app, mini) {
  const dir = process.env.SMOKE_DIR || '/tmp', log = [], rep = { errors: [] };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const js = code => win.webContents.executeJavaScript(code);
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) rep.errors.push(msg.slice(0, 300)); });
  const shot = async n => { const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(dir, `holo-${n}.png`), img.toPNG()); };
  win.webContents.once('did-finish-load', async () => {
    try {
      win.show(); await sleep(4500);
      rep.bridge = await js('typeof window.holo'); rep.markersL0 = await js("document.querySelectorAll('.hs').length"); rep.dock = await js("document.querySelectorAll('.dk').length");
      await shot('0-overview');
      await js("document.querySelector('.hs').click()"); await sleep(2500);
      rep.l1Title = await js("document.getElementById('vt').textContent"); rep.markersL1 = await js("document.querySelectorAll('.hs').length"); await shot('1-processor');
      await js("document.querySelectorAll('.li.ck')[1].click()"); await sleep(5000);   // PROCESSES
      rep.l2Rows = await js("document.querySelectorAll('tbody tr').length"); await shot('2-processes');
      await js("document.querySelector('tbody tr.ck').click()"); await sleep(2500);
      rep.l3Title = await js("document.getElementById('vt').textContent"); await shot('3-process');
      await js("[...document.querySelectorAll('.li.ck')].find(x=>x.textContent.includes('THREADS')).click()"); await sleep(2500);
      rep.l4Title = await js("document.getElementById('vt').textContent"); rep.l4Rows = await js("document.querySelectorAll('tbody tr').length"); await shot('4-threads');
      rep.crumbs = await js("document.getElementById('bc').textContent");
      await js("document.getElementById('bBack').click()"); await js("document.getElementById('bBack').click()"); await js("document.getElementById('bBack').click()"); await js("document.getElementById('bBack').click()"); await sleep(800);
      await js("document.querySelectorAll('.hs')[2].click()"); await sleep(2500);   // STORAGE
      await js("document.querySelector('.li.ck').click()"); await sleep(3000); await shot('5-disks');
      await js("document.getElementById('dk-settings').click()"); await sleep(1500); await shot('6-settings');
      // ---- new features ----
      const clickText = (sel, t) => js(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.textContent.includes(${JSON.stringify(t)}));if(!e)return false;e.click();return true})()`);
      await js("document.getElementById('bc').querySelector('span').click()"); await sleep(1000);               // HOME
      await js("document.querySelectorAll('.hs')[1].click()"); await sleep(1800);                                // MEMORY
      rep.memOverview = await clickText('.li.ck', 'RAM OVERVIEW'); await sleep(2500);
      rep.rangeBtns = await js("[...document.querySelectorAll('.bt')].map(b=>b.textContent.trim()).filter(t=>/^(1M|10M|1H|6H|24H|7D|30D)/.test(t)).length");
      rep.rangeClick = await clickText('.bt', '6H'); await sleep(2500); rep.graphAfterRange = await js("document.querySelectorAll('canvas[data-gi]').length"); await shot('7-memory-timeline');
      await js("document.getElementById('bc').querySelector('span').click()"); await sleep(1000);
      await js("document.querySelectorAll('.hs')[2].click()"); await sleep(1800);                                // STORAGE
      rep.procIO = await clickText('.li.ck', 'PER-PROCESS DISK I/O'); await sleep(6000);
      rep.procIORows = await js("document.querySelectorAll('tbody tr').length + ' rows / note: ' + ((document.querySelector('.note')||{}).textContent||'')"); await shot('8-process-io');
      await js("document.getElementById('bc').querySelector('span').click()"); await sleep(1000);
      await js("document.querySelectorAll('.hs')[0].click()"); await sleep(1800);
      rep.thermals = await clickText('.li.ck', 'THERMALS'); await sleep(2500); rep.fans = await clickText('.li.ck', 'FANS'); await sleep(2500);
      rep.fanView = await js("document.querySelector('.vb').textContent.slice(0,120)");
      // plain mode round trip through the real settings UI
      await js("document.getElementById('dk-settings').click()"); await sleep(1500);
      rep.settingsRows = await js("document.querySelectorAll('.fr').length");
      await js("[...document.querySelectorAll('.fr')].find(x=>x.textContent.includes('Plain 2D')).querySelector('input').click()"); await sleep(2500);
      rep.plainCanvasHidden = await js("getComputedStyle(document.getElementById('gl')).display"); await shot('9-settings-plain');
      await js("document.getElementById('bc').querySelector('span').click()"); await sleep(1500);
      rep.plainHomeItems = await js("document.querySelectorAll('.li.ck').length"); await shot('10-plain-home');
      await js("document.getElementById('dk-settings').click()"); await sleep(1500);
      await js("[...document.querySelectorAll('.fr')].find(x=>x.textContent.includes('Plain 2D')).querySelector('input').click()"); await sleep(2500);
      rep.canvasBack = await js("getComputedStyle(document.getElementById('gl')).display");
      // floating mini window
      mini.showInactive(); await sleep(5000);
      const mimg = await mini.webContents.capturePage(); fs.writeFileSync(path.join(dir, 'holo-11-mini.png'), mimg.toPNG());
      rep.miniVisible = mini.isVisible(); rep.miniOnTop = mini.isAlwaysOnTop();
      rep.ok = rep.errors.length === 0;
    } catch (e) { rep.fatal = String(e.message || e); }
    console.log('SMOKE_REPORT ' + JSON.stringify(rep)); app.exit(0);
  });
  setTimeout(() => { console.log('SMOKE_REPORT ' + JSON.stringify({ ...rep, timeout: true })); app.exit(1); }, 150000);
};
