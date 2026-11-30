import { createRoot } from 'react-dom/client';
import App from './App';
import { useStore } from './store';
import './styles.css';

const { merge } = useStore.getState();
if (window.holo) { window.holo.invoke('sys:snapshot').then(merge); window.holo.onTick(merge); }
else { // browser preview without Electron: fake data so the UI can be developed with plain `vite`
  const R = (a, b) => a + Math.random() * (b - a);
  merge({ os: { distro: 'Preview', release: '' }, cpuInfo: {}, memLayout: [{ size: 8e9, type: 'DDR4', clockSpeed: 3200, manufacturer: 'Demo' }, { size: 0 }],
    disks: [{ name: 'Demo NVMe', size: 5e11, type: 'NVMe', interfaceType: 'PCIe', vendor: 'Demo' }], fs: [{ mount: '/', type: 'ext4', size: 5e11, used: 3e11, use: 60 }],
    ifaces: [{ iface: 'eth0', ip4: '192.168.1.5', type: 'wired', speed: 1000, operstate: 'up' }], gpus: [{ model: 'Demo GPU', vendor: 'Demo', vram: 4096, bus: 'PCIe' }], temp: 52,
    conns: [{ proto: 'tcp', la: '0.0.0.0', lp: 22, pa: '', pp: 0, state: 'LISTEN', pid: 1, proc: 'sshd' }, { proto: 'tcp', la: '10.0.0.2', lp: 5000, pa: '1.1.1.1', pp: 443, state: 'ESTABLISHED', pid: 2, proc: 'browser' }],
    procs: Array.from({ length: 12 }, (_, i) => ({ pid: 100 + i, name: 'proc-' + i, cpu: R(0, 30), mem: R(0, 8) })) });
  setInterval(() => merge({ load: R(10, 95), cpus: Array.from({ length: 8 }, () => R(0, 100)), mem: { used: R(3e9, 7e9), total: 8e9, available: 2e9, buffcache: 1e9, swapused: 1e8, swaptotal: 1e9 },
    net: { rx: R(0, 3e6), tx: R(0, 1e6) }, io: { r: R(0, 6e7), w: R(0, 3e7) } }), 1000);
}
createRoot(document.getElementById('root')).render(<App />);
