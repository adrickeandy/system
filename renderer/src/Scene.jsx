import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { buildModels, anchorPos } from './models';
import { useStore } from './store';
import { MODELS } from './tree';

export default function Scene() {
  const host = useRef(), hs = useRef({}), spotsRef = useRef([]);
  const path = useStore((s) => s.path), go = useStore((s) => s.go);
  const spots = path.length === 0 ? MODELS.map((m) => ({ id: m.id, label: m.title }))
    : path.length === 1 ? MODELS.find((m) => m.id === path[0]).subs.map((s) => ({ id: s.id, label: s.title })) : [];
  spotsRef.current = spots;

  useEffect(() => {
    const el = host.current;
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); el.prepend(r.domElement);
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
    const models = buildModels();
    models.forEach((m, i) => { m.group.position.x = (i - 1.5) * 3.6; scene.add(m.group); });
    const cp = new THREE.Vector3(0, 1.8, 10.5), lk = new THREE.Vector3(0, 0.6, 0), look = lk.clone(), v = new THREE.Vector3();
    cam.position.copy(cp);
    let spin = 0, auto = 0, drag = null, last = 0, raf, w = 1, h = 1;
    const resize = () => { w = el.clientWidth; h = el.clientHeight; r.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); };
    resize(); addEventListener('resize', resize);
    const down = (e) => { if (e.target === r.domElement) drag = e.clientX; };
    const move = (e) => { if (drag != null) { spin += (e.clientX - drag) * 0.01; drag = e.clientX; } };
    const up = () => (drag = null);
    el.addEventListener('pointerdown', down); addEventListener('pointermove', move); addEventListener('pointerup', up);

    const loop = (ms) => {
      raf = requestAnimationFrame(loop);
      if (document.hidden || (drag == null && ms - last < 33)) return; // 30 fps idle, 60 while dragging
      last = ms;
      const S = useStore.getState(), lvl = S.path.length, sel = MODELS.findIndex((m) => m.id === S.path[0]);
      if (sel < 0) { cp.set(0, 1.8, 10.5); lk.set(0, 0.6, 0); }
      else { const x = models[sel].group.position.x; cp.set(x, 1.6, 6.2); lk.set(lvl >= 2 ? x - 1.4 : x, 0.6, 0); }
      cam.position.lerp(cp, 0.08); look.lerp(lk, 0.08); cam.lookAt(look);
      if (!S.frozen && drag == null) auto += 0.006;
      models.forEach((m, i) => {
        m.group.visible = sel < 0 || i === sel;
        m.group.rotation.y = auto + spin;
        m.e += ((i === sel && lvl === 1 ? 1 : 0) - m.e) * 0.1; m.explode(m.e);
        m.update(S.data, ms / 1000);
      });
      spotsRef.current.forEach((s, i) => {
        const e = hs.current[s.id]; if (!e) return;
        if (lvl === 0) v.copy(models[i].group.position).y += 2.5;
        else v.copy(models[sel].group.position).add(anchorPos(i, spotsRef.current.length));
        v.project(cam);
        e.style.transform = `translate(${(v.x * 0.5 + 0.5) * w}px,${(-v.y * 0.5 + 0.5) * h}px) translate(-50%,-50%)`;
        e.style.opacity = v.z < 1 ? 1 : 0;
      });
      r.render(scene, cam);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', resize); removeEventListener('pointermove', move); removeEventListener('pointerup', up); r.dispose(); r.domElement.remove(); };
  }, []);

  return (
    <div className="scene" ref={host}>
      {spots.map((s) => <button key={s.id} className="hs" ref={(e) => (hs.current[s.id] = e)} onClick={() => go(s.id)}>{s.label}</button>)}
    </div>
  );
}
