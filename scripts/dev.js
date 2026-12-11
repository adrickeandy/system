// Starts Vite, then Electron pointing at the dev server.
const { spawn } = require('child_process');
const vite = spawn('npx', ['vite', '--config', 'vite.config.js'], { stdio: 'inherit', shell: true });
setTimeout(() => {
  const el = spawn('npx', ['electron', '.'], { stdio: 'inherit', shell: true, env: { ...process.env, HOLO_DEV: 'http://localhost:5173' } });
  el.on('exit', () => { vite.kill(); process.exit(0); });
}, 3000);
