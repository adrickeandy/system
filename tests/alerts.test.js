const test = require('node:test');
const assert = require('node:assert/strict');
const { createAlerts } = require('../electron/worker/alerts');

test('hold times, cooldowns and recovery', () => {
  let t = 0; const got = []; const a = createAlerts(x => got.push(x.key), () => t);
  const hot = { cpu: { pct: 95 }, mem: { total: 100, used: 10, swapTotal: 0, swapUsed: 0 } };
  a.fast(hot); assert.equal(got.length, 0); t = 29000; a.fast(hot); assert.equal(got.length, 0);
  t = 31000; a.fast(hot); assert.deepEqual(got, ['cpu']); t = 40000; a.fast(hot); assert.equal(got.length, 1, 'cooldown');
  t = 50000; a.fast({ ...hot, cpu: { pct: 5 } }); t = 60000; a.fast(hot); t = 95000; a.fast(hot); assert.equal(got.length, 2, 'fires again after recovery');
});
test('memory, disk, temperature, battery, process hog', () => {
  let t = 0; const got = []; const a = createAlerts(x => got.push(x.key), () => t);
  a.fast({ cpu: { pct: 1 }, mem: { total: 100, used: 95, swapTotal: 10, swapUsed: 9 } });
  a.medium({ temp: { main: 90 }, battery: { hasBattery: true, percent: 10, isCharging: false }, procs: [{ pid: 7, name: 'p', cpu: 80 }] });
  a.slow({ fs: [{ mount: '/', use: 95 }] }); t = 121000; a.medium({ procs: [{ pid: 7, name: 'p', cpu: 80 }] });
  for (const k of ['mem', 'swap', 'temp', 'batt', 'disk/', 'hog7']) assert.ok(got.includes(k), k + ' in ' + got);
});

test('thresholds are editable and new listening ports raise one alert after the baseline', () => {
  let t = 0; const got = []; const a = createAlerts(x => got.push(x.key), () => t, { cpu: 50 });
  a.fast({ cpu: { pct: 60 }, mem: { total: 100, used: 1, swapTotal: 0, swapUsed: 0 } }); t = 31000; a.fast({ cpu: { pct: 60 }, mem: { total: 100, used: 1, swapTotal: 0, swapUsed: 0 } });
  assert.deepEqual(got, ['cpu']); a.setCfg({ mem: 5 }); a.fast({ cpu: { pct: 1 }, mem: { total: 100, used: 10, swapTotal: 0, swapUsed: 0 } }); assert.ok(got.includes('mem'));
  const ls = p => [{ protocol: 'tcp', localAddress: '0.0.0.0', localPort: p, state: 'LISTEN', process: 'x' }];
  a.listen(ls(22)); assert.equal(got.filter(k => k.startsWith('port')).length, 0, 'baseline'); a.listen(ls(22)); a.listen([...ls(22), ...ls(8080)]); a.listen([...ls(22), ...ls(8080)]);
  assert.deepEqual(got.filter(k => k.startsWith('port')), ['porttcp:8080']);
  a.smart([{ device: '/dev/sda', name: 'D', smartStatus: 'Ok' }]); assert.ok(!got.some(k => k.startsWith('smart')));
  a.smart([{ device: '/dev/sda', name: 'D', smartStatus: 'Failing' }]); assert.ok(got.some(k => k.startsWith('smart')));
});
