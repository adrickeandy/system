import { useEffect } from 'react';
import Scene from './Scene';
import { useStore } from './store';
import { MODELS, RATE } from './tree';
import { healthColor } from './models';

const hex = (n) => '#' + n.toString(16).padStart(6, '0');

export default function App() {
  const { path, data, back, home, jump, go, paused, togglePause, toggleFreeze } = useStore();
  const model = MODELS.find((m) => m.id === path[0]);
  const sub = model?.subs.find((s) => s.id === path[1]);
  const items = sub ? sub.items(data) : [];
  const item = items.find((i) => i.id === path[2]);
  const crumbs = [['PC', 0], model && [model.title, 1], sub && [sub.title, 2], item && [item.title, 3]].filter(Boolean);

  useEffect(() => {
    const k = (e) => {
      if (e.key === 'Escape' || e.key === 'Backspace') back();
      else if (e.key === 'Home') home();
      else if (e.key === ' ') { e.preventDefault(); togglePause(); }
      else if (e.key.toLowerCase() === 'r') toggleFreeze();
      else if (!path.length && '1234'.includes(e.key) && e.key) go(MODELS[+e.key - 1].id);
    };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  }, [path.length]);

  return (
    <div className="app">
      <Scene />
      <header>
        <b className="logo">HOLOCORE</b>
        <nav>{crumbs.map(([t, n], i) => <span key={i}>{i > 0 && ' › '}<a onClick={() => jump(n)}>{t}</a></span>)}</nav>
        {path.length > 0 && <button onClick={back}>◂ Back</button>}
      </header>
      {path.length === 2 && (
        <aside className="panel">
          <h2>{sub.title}</h2>
          {!items.length && <p className="dim">No data yet — this item arrives in Phase 2 or needs a tool that is not available.</p>}
          <ul>{items.slice(0, 300).map((i) => (
            <li key={i.id} tabIndex={0} onClick={() => go(i.id)} onKeyDown={(e) => e.key === 'Enter' && go(i.id)}>
              <span>{i.title}</span><em style={{ color: hex(healthColor(i.level)) }}>{i.value}</em>
              <i style={{ width: Math.min(100, i.level) + '%', background: hex(healthColor(i.level)) }} />
            </li>))}</ul>
        </aside>
      )}
      {path.length === 3 && item && (
        <aside className="panel">
          <h2>{item.title}</h2>
          <div className="big" style={{ color: hex(healthColor(item.level)) }}>{item.value}</div>
          <dl>{Object.entries(item.detail).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{String(v ?? '—')}</dd></div>)}</dl>
          <p className="dim">Live graphs and deeper levels (4–5) arrive in Phase 2.</p>
        </aside>
      )}
      <footer>
        <span>CPU <b style={{ color: hex(healthColor(data.load)) }}>{Math.round(data.load || 0)}%</b></span>
        <span>RAM <b>{data.mem ? Math.round((data.mem.used / data.mem.total) * 100) : 0}%</b></span>
        <span>↓ {RATE(data.net?.rx)} ↑ {RATE(data.net?.tx)}</span>
        <span className="dim">{data.os ? `${data.os.distro} ${data.os.release}` : ''}</span>
        <button onClick={togglePause}>{paused ? '▶ Resume' : '⏸ Pause'}</button>
        <button onClick={toggleFreeze}>⟳ Freeze</button>
        <button onClick={() => window.holo?.invoke('win:mini')}>▣ Mini</button>
      </footer>
    </div>
  );
}
