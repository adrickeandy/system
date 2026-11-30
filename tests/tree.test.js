import { describe, it, expect } from 'vitest';
import { MODELS } from '../renderer/src/tree.js';

const mock = {
  cpus: [10, 95], load: 50, temp: 60, procs: [{ pid: 1, name: 'a', cpu: 5, mem: 2 }],
  mem: { used: 4e9, total: 8e9, available: 4e9, buffcache: 1e9, swapused: 1e8, swaptotal: 1e9 },
  memLayout: [{ size: 8e9 }], disks: [{ name: 'd', size: 1e11 }], fs: [{ mount: '/', type: 'ext4', size: 1e11, used: 5e10, use: 50 }],
  ifaces: [{ iface: 'eth0', ip4: '1.2.3.4' }], gpus: [{ model: 'g', vram: 1 }],
  conns: [{ proto: 'tcp', la: '0.0.0.0', lp: 22, state: 'LISTEN', pid: 1 }],
};
describe('navigation tree', () => {
  it('has the 4 models with unique ids', () => {
    expect(MODELS.map((m) => m.id)).toEqual(['processor', 'memory', 'storage', 'network']);
  });
  it('every subsystem returns well-formed, unique items for mock and empty data', () => {
    for (const m of MODELS) for (const s of m.subs) for (const d of [mock, {}]) {
      const items = s.items(d);
      expect(Array.isArray(items), `${m.id}/${s.id}`).toBe(true);
      expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
      items.forEach((i) => { expect(typeof i.title).toBe('string'); expect(typeof i.detail).toBe('object'); });
    }
  });
  it('flags wildcard listeners as warnings', () => {
    const l = MODELS[3].subs.find((s) => s.id === 'listening').items(mock);
    expect(l[0].level).toBeGreaterThan(70);
  });
});
