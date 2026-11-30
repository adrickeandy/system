import * as THREE from 'three';
const HUE = 0x00e5ff;
export const healthColor = (p) => (p > 90 ? 0xff4455 : p > 70 ? 0xffb020 : 0x35ffb0);
const wm = (c = HUE, o = 0.75) => new THREE.MeshBasicMaterial({ color: c, wireframe: true, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false });
const mesh = (geo, c, o) => new THREE.Mesh(geo, wm(c, o));
const part = (g, m, x, y, z) => { m.position.set(x, y, z); m.userData.b = m.position.clone(); g.add(m); return m; };
function base(g) {
  const ring = mesh(new THREE.TorusGeometry(1.7, 0.02, 6, 64), HUE, 0.9); ring.rotation.x = Math.PI / 2; ring.position.y = -0.6; g.add(ring);
  const beam = mesh(new THREE.CylinderGeometry(1.1, 1.7, 2.6, 24, 1, true), HUE, 0.1); beam.position.y = 0.7; g.add(beam);
}
// wraps a group: explode() pushes parts outward when the model is opened (level 1)
const mk = (g, update) => ({ group: g, update, e: 0,
  explode(e) { g.children.forEach((c) => { if (c.userData.b) c.position.copy(c.userData.b).multiplyScalar(1 + e * 0.5).y += e * 0.35; }); } });

function processor() {
  const g = new THREE.Group(); base(g);
  part(g, mesh(new THREE.BoxGeometry(2.2, 0.12, 2.2), HUE, 0.5), 0, 0.2, 0);
  const cores = [];
  for (let i = 0; i < 16; i++) cores.push(part(g, mesh(new THREE.BoxGeometry(0.38, 0.22, 0.38), HUE, 0.9), (i % 4 - 1.5) * 0.5, 0.38, (Math.floor(i / 4) - 1.5) * 0.5));
  for (let i = 0; i < 5; i++) part(g, mesh(new THREE.BoxGeometry(2, 0.5, 0.05), HUE, 0.35), 0, 0.9, (i - 2) * 0.4);
  return mk(g, (d) => cores.forEach((c, i) => { const n = d.cpus?.length || 1, l = d.cpus?.[i % n] ?? 0; c.material.color.setHex(healthColor(l)); c.scale.y = 0.6 + l / 35; }));
}
function memory() {
  const g = new THREE.Group(); base(g);
  part(g, mesh(new THREE.BoxGeometry(3, 0.08, 0.9), HUE, 0.5), 0, 0.2, 0);
  const chips = [];
  for (let i = 0; i < 8; i++) chips.push(part(g, mesh(new THREE.BoxGeometry(0.28, 0.22, 0.5), HUE, 0.9), (i - 3.5) * 0.36, 0.34, 0));
  part(g, mesh(new THREE.BoxGeometry(2.4, 0.15, 0.7), 0xb46bff, 0.5), 0, -0.25, 0);
  return mk(g, (d, t) => { const u = d.mem ? (d.mem.used / d.mem.total) * 100 : 0;
    chips.forEach((c, i) => { c.material.color.setHex(healthColor(u)); c.scale.y = 0.5 + (u / 100) * 2 * (0.9 + 0.1 * Math.sin(t * 2 + i)); }); });
}
function storage() {
  const g = new THREE.Group(); base(g);
  const plats = [0, 1, 2].map((i) => part(g, mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.04, 32), HUE, 0.6), 0, 0.1 + i * 0.22, 0));
  const arm = part(g, mesh(new THREE.BoxGeometry(1.3, 0.05, 0.08), 0xffb020, 0.9), 0.9, 0.7, 0);
  for (let i = 0; i < 4; i++) part(g, mesh(new THREE.BoxGeometry(0.3, 0.12, 0.3), 0xb46bff, 0.7), -1.6, 0.1, (i - 1.5) * 0.4);
  return mk(g, (d, t) => { const io = (d.io?.r || 0) + (d.io?.w || 0), s = 0.02 + Math.min(io / 5e7, 0.3);
    plats.forEach((p) => (p.rotation.y += s)); arm.rotation.y = 0.5 + Math.sin(t * 3) * Math.min(0.1 + io / 2e7, 0.6);
    const u = Math.max(0, ...(d.fs || []).map((f) => f.use)); plats.forEach((p) => p.material.color.setHex(u > 90 ? 0xff4455 : u > 70 ? 0xffb020 : HUE)); });
}
function network() {
  const g = new THREE.Group(); base(g);
  const globe = part(g, mesh(new THREE.IcosahedronGeometry(1, 2), HUE, 0.5), 0, 0.9, 0);
  const arcs = [];
  for (let i = 0; i < 6; i++) {
    const p = (a, b) => new THREE.Vector3(Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b));
    const A = p(i * 1.1, 0.4), B = p(i * 1.1 + 2.2, -0.3), M = A.clone().add(B).multiplyScalar(0.5).normalize().multiplyScalar(1.9);
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(new THREE.QuadraticBezierCurve3(A, M, B).getPoints(24)),
      new THREE.LineBasicMaterial({ color: 0x35ffb0, transparent: true, blending: THREE.AdditiveBlending }));
    l.position.y = 0.9; g.add(l); arcs.push(l);
  }
  for (let i = 0; i < 3; i++) part(g, mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.9, 6), HUE, 0.9), (i - 1) * 0.8, -0.1, 1.2);
  return mk(g, (d, t) => { const tr = (d.net?.rx || 0) + (d.net?.tx || 0), a = 0.25 + Math.min(tr / 1e6, 0.7);
    arcs.forEach((l, i) => (l.material.opacity = a * (0.6 + 0.4 * Math.sin(t * 3 + i)))); globe.scale.setScalar(1 + Math.sin(t * 2) * 0.02); });
}
export const buildModels = () => [processor(), memory(), storage(), network()];
export const anchorPos = (i, n) => { const a = (i / n) * Math.PI * 2; return new THREE.Vector3(Math.cos(a) * 2.4, 0.6 + (i % 2) * 0.6, Math.sin(a) * 1.5); };
