const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { History } = require('../electron/worker/history');

test('fine ring, per-minute averages, range queries and downsampling', () => {
  const h = new History(), t0 = 1700000000000;
  for (let i = 0; i < 7200; i++) h.add('cpu', t0 + i * 1000, i % 100);       // 2 hours at 1 sample / second
  const last = t0 + 7199 * 1000;
  assert.equal(h.fine.cpu.length, 3600, 'fine ring keeps the last hour');
  const hour = h.get('cpu', 3600, 240, last); assert.ok(hour.values.length <= 240 && hour.values.length > 100);
  const six = h.get('cpu', 21600, 100, last); assert.ok(six.values.length > 50 && six.values.length <= 120, 'coarse series for long ranges: ' + six.values.length);
  assert.ok(six.values.every(v => v >= 0 && v <= 100));
  assert.deepEqual(h.get('nothing', 60, 10, last).values, []);
});
test('retention pruning, persistence round trip and clear', () => {
  const h = new History(); h.days = 1;
  const now = Date.now();
  for (let i = 0; i < 3000; i++) h.add('mem', now - (3000 - i) * 60000, 50);   // 50 hours of minutes
  assert.ok(h.coarse.mem.length <= 1440, 'kept at most one day: ' + h.coarse.mem.length);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hist-')), 'history.json');
  assert.ok(h.save(f)); const h2 = new History(); h2.days = 1; assert.ok(h2.load(f)); assert.ok(Math.abs(h2.coarse.mem.length - h.coarse.mem.length) <= 2, 'round trip keeps the data (prune boundary may drop 1-2 points)');
  h2.clear(); assert.deepEqual(h2.coarse, {});
  fs.writeFileSync(f, 'not json'); assert.equal(new History().load(f), false);
});
test('history can be switched off', () => { const h = new History(); h.keepCoarse = false; for (let i = 0; i < 200; i++) h.add('x', i * 60000, 1); assert.equal(h.coarse.x, undefined); assert.ok(h.fine.x.length); });
