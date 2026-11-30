import { create } from 'zustand';
export const useStore = create((set, get) => ({
  data: {}, path: [], paused: false, frozen: false,
  merge: (m) => { if (!get().paused) set((s) => ({ data: { ...s.data, ...m } })); },
  go: (id) => set((s) => ({ path: s.path.length < 3 ? [...s.path, id] : s.path })),
  back: () => set((s) => ({ path: s.path.slice(0, -1) })),
  home: () => set({ path: [] }),
  jump: (n) => set((s) => ({ path: s.path.slice(0, n) })),
  togglePause: () => { const v = !get().paused; window.holo?.invoke('sys:pause', v); set({ paused: v }); },
  toggleFreeze: () => set((s) => ({ frozen: !s.frozen })),
}));
