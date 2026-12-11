// Three.js hologram scene: four live-data-driven models, camera zoom between levels, hotspot projection.
import * as THREE from 'three';

export function createScene(canvas) {
  const R = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  R.setPixelRatio(Math.min(devicePixelRatio, 2));
  const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(45, 1, .1, 100);
  let C = 0x39ff7a, cur = null, focusIdx = null, focusLevel = 0, reduce = false, yaw = 0, yawV = 0;
  const ALL = [];
  const dtx = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'), g = x.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, '#fff'); g.addColorStop(.4, 'rgba(255,255,255,.6)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); })();
  const reg = (m, o) => { m.transparent = true; m.blending = THREE.AdditiveBlending; m.depthWrite = false; m.opacity = o; m.userData.o = o; (cur || ALL).push(m); return m; };
  const wf = (g, o = .5) => new THREE.LineSegments(new THREE.WireframeGeometry(g), reg(new THREE.LineBasicMaterial({ color: C }), o));
  const bm = (g, o = .5) => new THREE.Mesh(g, reg(new THREE.MeshBasicMaterial({ color: C, side: THREE.DoubleSide }), o));
  const pts = (a, s, o = .8) => new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(a, 3)), reg(new THREE.PointsMaterial({ color: C, size: s, map: dtx }), o));
  const lines = (a, o = .6) => new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(a, 3)), reg(new THREE.LineBasicMaterial({ color: C }), o));
  const at = (o, x, y, z) => { o.position.set(x, y, z); return o; };
  const Bx = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const rnd = Math.random;

  function cpuM(g) {
    const cores = [];
    g.add(at(wf(Bx(2.2, .12, 2.2), .7), -.4, 0, 0));
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { const m = at(bm(Bx(.4, .1, .4), .5), -.4 + (c - 1.5) * .5, .12, (r - 1.5) * .5); g.add(m); cores.push(m); }
    const gpu = at(bm(Bx(.8, .08, .8), .5), 1.35, .05, .2); g.add(gpu, at(wf(Bx(.9, .1, .9), .7), 1.35, .05, .2));
    g.add(at(wf(Bx(.5, .08, .5), .6), -1.5, 0, 1.3), at(wf(Bx(.5, .06, .4), .6), 1.3, 0, -1.2));
    for (let i = 0; i < 9; i++) g.add(at(wf(Bx(1.9, .45, .03), .35), -.4, .45, -.8 + i * .2));
    const pins = []; for (let x = 0; x < 12; x++) for (let z = 0; z < 12; z++) pins.push(-1.4 + x * .19, -.12, -1 + z * .19);
    g.add(pts(pins, .035, .5));
    return S => {
      const c = S.fast && S.fast.cpu; if (!c) return;
      cores.forEach((m, i) => { let v = 0, n = 0; for (let j = i; j < c.cores.length; j += 16) { v += c.cores[j]; n++; } v = n ? v / n : 0; m.material.userData.o = .12 + .88 * v / 100; m.scale.y = 1 + v / 60; });
      const gp = (S.med && S.med.gpu && S.med.gpu[0]) || (S.slow && S.slow.gpu && S.slow.gpu[0]) || {};
      gpu.material.userData.o = .1 + .9 * (gp.utilizationGpu || 0) / 100;
    };
  }
  function memM(g) {
    const chips = []; g.add(at(wf(Bx(3.2, .9, .08), .7), 0, .5, 0));
    for (let i = 0; i < 8; i++) { const gm = Bx(.28, .48, .06); gm.translate(0, .24, 0); const f = at(bm(gm, .6), -1.2 + i * .34, .3, .04); g.add(f, at(wf(Bx(.3, .5, .1), .7), -1.2 + i * .34, .55, .04)); chips.push(f); }
    const ct = []; for (let i = 0; i < 40; i++) ct.push(-1.5 + i * .077, .08, .05); g.add(pts(ct, .05, .9));
    g.add(at(wf(Bx(2.8, .3, .06), .6), 0, -.7, 0));
    const sg = Bx(2.7, .24, .05); sg.translate(1.35, 0, 0); const sf = at(bm(sg, .6), -1.35, -.7, .02); g.add(sf);
    return S => {
      const m = S.fast && S.fast.mem; if (!m || !m.total) return;
      const f = m.used / m.total; chips.forEach((c, i) => { c.scale.y = Math.max(.02, Math.min(1, f * 8 - i)); });
      sf.scale.x = Math.max(.01, m.swapTotal ? m.swapUsed / m.swapTotal : .01);
    };
  }
  function diskM(g) {
    const pl = new THREE.Group(); g.add(pl);
    [0, .14, .28].forEach(y => pl.add(at(wf(new THREE.CylinderGeometry(1.1, 1.1, .03, 32), .5), 0, y, 0)));
    pl.add(at(wf(new THREE.CylinderGeometry(.2, .2, .4, 12), .8), 0, .14, 0));
    const ang = []; for (let i = 0; i < 24; i++) { const a = i / 24 * 6.283; ang.push(Math.cos(a) * .3, .3, Math.sin(a) * .3, Math.cos(a) * 1.05, .3, Math.sin(a) * 1.05); } pl.add(lines(ang, .3));
    const arm = new THREE.Group(); arm.position.set(1.3, .4, 1.1); arm.add(at(wf(Bx(1.7, .06, .12), .8), -.85, 0, 0)); g.add(arm);
    const nand = []; for (let i = 0; i < 4; i++) { const m = at(bm(Bx(.4, .1, .3), .5), -1.9, .05, -.7 + i * .45); g.add(m, at(wf(Bx(.42, .12, .32), .7), -1.9, .05, -.7 + i * .45)); nand.push(m); }
    g.add(at(wf(Bx(.5, .15, .35), .7), 1.9, .05, -.9), at(wf(Bx(.5, .12, .4), .6), -1, 0, 1.3));
    return (S, t) => {
      const io = (S.fast && S.fast.io) || { r: 0, w: 0 }, k = Math.min(1, (io.r + io.w) / 5e7);
      pl.rotation.y += .01 + k * .25; arm.rotation.y = -.55 + Math.sin(t * (1 + k * 6)) * .25 * (.3 + k);
      nand.forEach((m, i) => { m.material.userData.o = .15 + .85 * k * (.5 + .5 * Math.sin(t * 5 + i)); });
    };
  }
  function netM(g) {
    g.add(at(wf(new THREE.SphereGeometry(.95, 20, 14), .3), 0, .4, 0));
    const d = []; for (let k = 0; k < 500; k++) { const u = rnd() * 2 - 1, a = rnd() * 6.283, s = Math.sqrt(1 - u * u), la = Math.asin(u); if (Math.sin(a * 3 + 1) * Math.cos(la * 3) + Math.sin(la * 5 + a * 2) * .6 > .25) d.push(Math.cos(a) * s * .96, .4 + u * .96, Math.sin(a) * s * .96); }
    g.add(pts(d, .04, .9));
    const cen = new THREE.Vector3(0, .4, 0), P0 = [[.3, .9, .8], [-.8, .4, .4], [.5, -.1, .8], [-.4, 1.2, .6]].map(p => new THREE.Vector3(...p)), arcs = [];
    [[0, 1], [1, 2], [2, 3], [3, 0]].forEach(([i, j]) => {
      const m = P0[i].clone().add(P0[j]).multiplyScalar(.5).sub(cen).setLength(1.6).add(cen), c = new THREE.QuadraticBezierCurve3(P0[i], m, P0[j]);
      g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(c.getPoints(24)), reg(new THREE.LineBasicMaterial({ color: C }), .5))); arcs.push(c);
    });
    const tp = pts(new Array(12).fill(0), .1, 1); g.add(tp);
    [-1.8, 1.8].forEach(x => { g.add(at(lines([0, 0, 0, 0, 1.6, 0], .8), x, -.3, 0)); for (let i = 1; i < 4; i++) g.add(at(wf(new THREE.TorusGeometry(.12 * i, .01, 4, 24), .5), x, .5 + i * .25, 0)); });
    for (let i = 1; i < 4; i++) g.add(at(wf(new THREE.TorusGeometry(.18 * i, .008, 4, 24, Math.PI), .5), 0, 1.45, .6));
    g.add(at(wf(Bx(.4, .45, .08), .6), .9, -.5, .8), at(wf(Bx(.4, .2, .1), .6), -.9, -.4, .8));
    return (S, t) => {
      const rate = ((S.fast && S.fast.net) || []).reduce((a, n) => a + n.rx + n.tx, 0), k = Math.min(1, rate / 5e6), a = tp.geometry.attributes.position.array;
      arcs.forEach((c, i) => { const p = c.getPoint((t * (.2 + k * .8) + i * .25) % 1); a[i * 3] = p.x; a[i * 3 + 1] = p.y; a[i * 3 + 2] = p.z; });
      tp.geometry.attributes.position.needsUpdate = true;
    };
  }

  const POS = [-4.8, -1.6, 1.6, 4.8], models = [cpuM, memM, diskM, netM].map((fn, i) => {
    const group = new THREE.Group(), mats = []; cur = mats; group.position.x = POS[i]; sc.add(group);
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.9, 1.95, 64), reg(new THREE.MeshBasicMaterial({ color: C, side: THREE.DoubleSide }), .5)); ring.rotation.x = -Math.PI / 2; ring.position.y = -.95; group.add(ring);
    const upd = fn(group); cur = null; return { group, mats, upd, fade: 1, tf: 1 };
  });
  { cur = ALL; const gr = new THREE.GridHelper(16, 32); gr.material = reg(new THREE.LineBasicMaterial({ color: C }), .1); gr.position.y = -.96; sc.add(gr); cur = null; }

  const T = { p: new THREE.Vector3(0, 1.2, 11), l: new THREE.Vector3() }, look = new THREE.Vector3(), v3 = new THREE.Vector3();
  function target() {
    const asp = cam.aspect || 1.7;
    if (focusIdx == null) { T.p.set(0, 1.3, 11 * Math.max(1, 1.75 / asp)); T.l.set(0, 0, 0); return; }
    const dist = Math.max(2.7, 5.6 - (focusLevel - 1) * .9) * Math.max(1, 1.2 / asp), sh = asp > 1.1 ? Math.min(1.9, dist * .34) : 0;
    T.p.set(POS[focusIdx] + sh, .9, dist); T.l.set(POS[focusIdx] + sh, .25, 0);
  }
  cam.position.copy(T.p); target();

  function resize() { const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight; R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); target(); }
  return {
    resize,
    focus(i, level) { focusIdx = i; focusLevel = level; models.forEach((m, k) => { m.tf = i == null ? 1 : k === i ? 1 : .1; }); target(); },
    setColor(hex) { C = parseInt(hex.slice(1), 16); [...ALL, ...models.flatMap(m => m.mats)].forEach(m => m.color.set(C)); },
    setReduce(b) { reduce = b; },
    drag(dx) { yawV = dx * .01; yaw += yawV; },
    project(i, local) {
      v3.set(local[0], local[1], local[2]); models[i].group.localToWorld(v3); v3.project(cam);
      return { x: (v3.x + 1) / 2 * canvas.clientWidth, y: (1 - v3.y) / 2 * canvas.clientHeight, v: v3.z < 1 };
    },
    frame(S, t, dt) {
      cam.position.lerp(T.p, Math.min(1, 3 * dt)); look.lerp(T.l, Math.min(1, 3 * dt)); cam.lookAt(look);
      yaw += yawV; yawV *= .94;
      models.forEach((m, i) => {
        m.fade += (m.tf - m.fade) * Math.min(1, 4 * dt);
        m.group.rotation.y = focusIdx === i ? Math.sin(t * .3) * .45 : (reduce ? 0 : t * .25 + i * 1.3) + yaw;
        m.upd(S, t);
        const fl = reduce ? 1 : .92 + .08 * rnd();
        m.mats.forEach(x => { x.opacity = x.userData.o * m.fade * fl; });
      });
      R.render(sc, cam);
    }
  };
}
