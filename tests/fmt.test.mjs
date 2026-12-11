import test from 'node:test';
import assert from 'node:assert/strict';
import { B, P, HZ, DUR, esc, squarify } from '../renderer/src/fmt.mjs';

test('byte formatting', () => { assert.equal(B(0), '0 B'); assert.equal(B(1536), '1.5 KB'); assert.equal(B(5 * 1024 ** 3), '5.0 GB'); });
test('percent / hz / duration / escape', () => {
  assert.equal(P(12.345, 1), '12.3%'); assert.equal(HZ(3200), '3.20 GHz'); assert.equal(DUR(90061), '1d 1h 1m'); assert.equal(esc('<a href="x">&'), '&lt;a href=&quot;x&quot;&gt;&amp;');
});
test('squarify keeps total area and stays inside the box', () => {
  const items = [6, 6, 4, 3, 2, 2, 1].map((size, i) => ({ size, i })), out = squarify(items, 0, 0, 100, 60);
  assert.equal(out.length, items.length);
  const area = out.reduce((a, r) => a + r.rw * r.rh, 0); assert.ok(Math.abs(area - 6000) < 1e-6, 'area ' + area);
  out.forEach(r => { assert.ok(r.rx >= -1e-9 && r.ry >= -1e-9 && r.rx + r.rw <= 100 + 1e-6 && r.ry + r.rh <= 60 + 1e-6); });
});
