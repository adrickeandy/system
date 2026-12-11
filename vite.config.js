import { defineConfig } from 'vite';
import { resolve } from 'path';
export default defineConfig({
  root: 'renderer',
  base: './',
  server: { port: 5173, strictPort: true },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: { input: { main: resolve(__dirname, 'renderer/index.html'), mini: resolve(__dirname, 'renderer/mini.html') } }
  }
});
