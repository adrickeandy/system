const test = require('node:test');
const assert = require('node:assert/strict');
const { fork } = require('child_process');
const path = require('path');
const { WorkerClient } = require('../electron/workerClient');

test('worker streams fast ticks and answers snapshots and scans', { timeout: 60000 }, async () => {
  let fastTick = null; const progress = [];
  const wc = new WorkerClient({
    fork: () => { const p = fork(path.join(__dirname, '..', 'electron', 'worker', 'data.js')); p.postMessage = m => p.send(m); return p; },
    onTick: m => { if (m.tier === 'fast' && !fastTick) fastTick = m.d; }, onScan: m => progress.push(m)
  });
  try {
    for (let i = 0; i < 100 && !fastTick; i++) await new Promise(r => setTimeout(r, 200));
    assert.ok(fastTick, 'got a fast tick');
    assert.ok(fastTick.cpu && Array.isArray(fastTick.cpu.cores) && fastTick.mem.total > 0 && Array.isArray(fastTick.net) && fastTick.io);
    const os = await wc.request('osInfo', {}); assert.ok(os.os && typeof os.os.platform === 'string');
    const hs = await wc.request('history', { metric: 'cpu', range: 600 }); assert.ok(Array.isArray(hs.values) && hs.values.length >= 1, 'history has samples');
    const pio = await wc.request('procIO', {}); assert.ok(Array.isArray(pio.rows));
    const sw = await wc.request('swapUsers', {}); assert.ok(Array.isArray(sw.rows));
    const fans = await wc.request('fans', {}); assert.ok(Array.isArray(fans.rows));
    const fw = await wc.request('fwRules', {}); assert.ok(Array.isArray(fw.rows));
    const su = await wc.request('startup', {}); assert.ok(Array.isArray(su));
    const sd = await wc.request('svcDetail', { name: 'bad name; id' }); assert.match(sd.error || sd.note || '', /invalid|unavailable|not/i);
    const bad = await wc.request('smart', { device: 'rm -rf /' }); assert.match(bad.error, /invalid/);
    const lat = await wc.request('latency', { host: 'bad host; id' }); assert.match(lat.error, /invalid/);
    await assert.rejects(wc.request('nope', {}), /unknown snapshot/);
    const fs = require('fs'), os2 = require('os'), dir = fs.mkdtempSync(path.join(os2.tmpdir(), 'hs-'));
    fs.mkdirSync(path.join(dir, 'sub')); fs.writeFileSync(path.join(dir, 'sub', 'a.bin'), Buffer.alloc(5000)); fs.writeFileSync(path.join(dir, 'b.bin'), Buffer.alloc(2000)); fs.writeFileSync(path.join(dir, 'c.bin'), Buffer.alloc(2000));
    const done = await new Promise(res => { wc.o.onScan = m => { if (m.t === 'scandone') res(m); }; wc.scan('t1', 'folder', dir); });
    assert.equal(done.data[0].name, 'sub'); assert.equal(done.data[0].size, 5000); assert.equal(done.data.length, 3);
    const big = Buffer.alloc(1100000, 7); fs.writeFileSync(path.join(dir, 'd1.dat'), big); fs.writeFileSync(path.join(dir, 'sub', 'd2.dat'), big);
    const dup = await new Promise(res => { wc.o.onScan = m => { if (m.t === 'scandone') res(m); }; wc.scan('t2', 'dupes', dir); });
    assert.equal(dup.data.length, 1); assert.equal(dup.data[0].files.length, 2);
  } finally { wc.stop(); }
});
