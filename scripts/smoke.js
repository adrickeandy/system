// Headless UI smoke test (Linux): needs xvfb. Opens models, drills to level 4, writes screenshots to ./smoke-shots
const { spawnSync } = require('child_process');
const fs = require('fs');
fs.mkdirSync('smoke-shots', { recursive: true });
const r = spawnSync('xvfb-run', ['-a', '-s', '-screen 0 1440x900x24', 'npx', 'electron', '.', '--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  { stdio: ['ignore', 'pipe', 'inherit'], shell: process.platform === 'win32', env: { ...process.env, HOLO_SMOKE: '1', SMOKE_DIR: 'smoke-shots' }, encoding: 'utf8' });
const line = (r.stdout || '').split('\n').find(l => l.startsWith('SMOKE_REPORT '));
console.log(line ? JSON.stringify(JSON.parse(line.slice(13)), null, 2) : 'no report (is xvfb installed?)');
process.exit(line && JSON.parse(line.slice(13)).ok ? 0 : 1);
