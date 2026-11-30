// Data worker (utility process). Polls systeminformation in tiers and posts partial updates.
const si = require('systeminformation');
const port = process.parentPort;
const send = (m) => port.postMessage(m);
const TIERS = { full: [1000, 4000], hidden: [5000, 10000], mini: [2000, 0] };
let mode = 'full', paused = false, timers = [];

const fast = async () => {
  if (paused) return;
  try { const l = await si.currentLoad(); send({ load: l.currentLoad, cpus: l.cpus.map((c) => c.load) }); } catch {}
  try { const m = await si.mem(); send({ mem: { used: m.active, total: m.total, available: m.available, buffcache: m.buffcache, swapused: m.swapused, swaptotal: m.swaptotal } }); } catch {}
  try { const n = await si.networkStats(); send({ net: { rx: n.reduce((a, x) => a + (x.rx_sec || 0), 0), tx: n.reduce((a, x) => a + (x.tx_sec || 0), 0) } }); } catch {}
  try { const f = await si.fsStats(); send({ io: { r: f?.rx_sec || 0, w: f?.wx_sec || 0 } }); } catch {}
};
const medium = async () => {
  if (paused) return;
  try {
    const p = await si.processes();
    send({ procs: p.list.map((x) => ({ pid: x.pid, name: x.name, cpu: x.cpu, mem: x.mem })).sort((a, b) => b.cpu - a.cpu).slice(0, 400) });
  } catch {}
  try { const t = await si.cpuTemperature(); send({ temp: t.main }); } catch {}
  try {
    const c = await si.networkConnections();
    send({ conns: c.slice(0, 400).map((x) => ({ proto: x.protocol, la: x.localAddress, lp: x.localPort, pa: x.peerAddress, pp: x.peerPort, state: x.state, pid: x.pid, proc: x.process })) });
  } catch {}
};
const slow = async () => { try { send({ fs: await si.fsSize() }); } catch {} };
const once = async () => {
  const q = { cpuInfo: si.cpu, os: si.osInfo, disks: si.diskLayout, ifaces: si.networkInterfaces, memLayout: si.memLayout, gpus: () => si.graphics().then((g) => g.controllers) };
  for (const [k, fn] of Object.entries(q)) { try { send({ [k]: await fn() }); } catch {} }
  slow();
};
function schedule() {
  timers.forEach(clearInterval);
  const [f, m] = TIERS[mode];
  timers = [setInterval(fast, f), setInterval(slow, 30000)];
  if (m) timers.push(setInterval(medium, m));
}
port.on('message', ({ data }) => {
  if (data.type === 'mode') { mode = data.mode; schedule(); }
  if (data.type === 'pause') paused = !!data.value;
});
once(); fast(); medium(); schedule();
