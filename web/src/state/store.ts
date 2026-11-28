import { create } from 'zustand';
import type { Basemap, Bbox, Layer, Mode, RangeKey } from '../data/types';
import { DEFAULT_STATE, decodeState, encodeState, type UrlState } from '../lib/url';

interface AppState extends UrlState {
  drawing: boolean;
  basemap: Basemap;
  setMode: (m: Mode) => void;
  setLayer: (l: Layer) => void;
  setRange: (r: RangeKey) => void;
  toggleTier: (t: 1 | 2 | 3) => void;
  setAoi: (b: Bbox | null) => void;
  select: (id: string | null) => void;
  setDrawing: (on: boolean) => void;
  setBasemap: (b: Basemap) => void;
  reset: () => void;
  hydrate: () => void;
}

const urlPart = (s: AppState): UrlState => ({
  mode: s.mode, layer: s.layer, range: s.range, tiers: s.tiers, aoi: s.aoi, selected: s.selected,
});

export const useApp = create<AppState>()((set) => ({
  ...decodeState(typeof window === 'undefined' ? '' : window.location.search),
  drawing: false,
  basemap: 'map',
  setMode: (mode) => set({ mode, selected: null }),
  setLayer: (layer) => set({ layer }),
  setRange: (range) => set({ range }),
  toggleTier: (t) =>
    set((s) => ({ tiers: (s.tiers.includes(t) ? s.tiers.filter((x) => x !== t) : [...s.tiers, t]).sort() })),
  setAoi: (aoi) => set({ aoi, drawing: false }),
  select: (selected) => set({ selected }),
  setDrawing: (drawing) => set({ drawing }),
  setBasemap: (basemap) => set({ basemap }),
  reset: () => set({ ...DEFAULT_STATE, drawing: false, basemap: 'map' }),
  hydrate: () => set(decodeState(window.location.search)),
}));

// Keep the URL in step so any view can be shared as a link.
let last = '';
useApp.subscribe((s) => {
  const qs = encodeState(urlPart(s));
  if (qs === last) return;
  last = qs;
  window.history.replaceState(null, '', `${window.location.pathname}${qs}${window.location.hash}`);
});
