'use strict';
// Talks to the data worker (an Electron utilityProcess, or any object with on/postMessage/kill).
class WorkerClient {
  constructor(o) { this.o = o; this.id = 0; this.pend = new Map(); this.stopped = false; this.start(); }
  start() {
    this.p = this.o.fork();
    this.p.on('message', m => this.msg(m));
    this.p.on('exit', () => { if (!this.stopped) setTimeout(() => this.start(), 2000); });
  }
  post(m) { try { this.p.postMessage(m); } catch {} }
  msg(m) {
    if (!m) return;
    if (m.t === 'res') {
      const p = this.pend.get(m.id);
      if (p) { clearTimeout(p.to); this.pend.delete(m.id); m.error ? p.rej(new Error(m.error)) : p.res(m.data); }
    } else if (m.t === 'saved') { if (this._fl) this._fl(); }
    else if (m.t === 'tick') this.o.onTick && this.o.onTick(m);
    else if (m.t === 'alert') this.o.onAlert && this.o.onAlert(m);
    else if (m.t === 'scanprog' || m.t === 'scandone') this.o.onScan && this.o.onScan(m);
  }
  request(name, args, ms = 60000) {
    return new Promise((res, rej) => {
      const id = ++this.id;
      const to = setTimeout(() => { this.pend.delete(id); rej(new Error('timeout')); }, ms);
      this.pend.set(id, { res, rej, to });
      this.post({ cmd: 'req', id, name, args: args || {} });
    });
  }
  mode(m) { this.post({ cmd: 'mode', mode: m }); }
  need(t) { this.post({ cmd: 'need', topics: t }); }
  scan(id, kind, p) { this.post({ cmd: 'scan', id, kind, path: p }); }
  cancel(id) { this.post({ cmd: 'cancel', id }); }
  flush() { return new Promise(r => { const t = setTimeout(r, 2500); this._fl = () => { clearTimeout(t); r(); }; this.post({ cmd: 'save' }); }); }
  stop() { this.stopped = true; try { this.p.kill(); } catch {} }
}
module.exports = { WorkerClient };
