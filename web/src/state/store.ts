import { create } from 'zustand';
import type { Basemap, Bbox, Layer, RangeKey } from '../data/types';
import { DEFAULT_STATE, decodeState, encodeState, type Overlay, type UrlState } from '../lib/url';

interface AppState extends UrlState {
  drawing: boolean;
  basemap: Basemap;
  /** timeline playhead (epoch ms); null means "now" (the end of the data window) */
  cursor: number | null;
  playing: boolean;
  /** hours ahead shown by the smoke forecast layer */
  smokeHour: number;
  setReplay: (id: string | null) => void;
  setLayer: (l: Layer) => void;
  setRange: (r: RangeKey) => void;
  toggleTier: (t: 1 | 2 | 3) => void;
  setAoi: (b: Bbox | null) => void;
  select: (id: string | null) => void;
  setDrawing: (on: boolean) => void;
  setBasemap: (b: Basemap) => void;
  toggleOverlay: (o: Overlay) => void;
  setCursor: (ms: number | null) => void;
  setPlaying: (on: boolean) => void;
  setSmokeHour: (h: number) => void;
  reset: () => void;
  hydrate: () => void;
}

const urlPart = (s: AppState): UrlState => ({
  mode: s.mode,
  replayId: s.replayId,
  layer: s.layer,
  range: s.range,
  tiers: s.tiers,
  aoi: s.aoi,
  selected: s.selected,
  overlays: s.overlays,
});

const TRANSIENT = { drawing: false, basemap: 'map' as Basemap, cursor: null, playing: false, smokeHour: 0 };

export const useApp = create<AppState>()((set) => ({
  ...decodeState(typeof window === 'undefined' ? '' : window.location.search),
  ...TRANSIENT,
  setReplay: (id) =>
    set({ mode: id ? 'replay' : 'live', replayId: id, selected: null, cursor: null, playing: false, aoi: null }),
  setLayer: (layer) => set({ layer }),
  setRange: (range) => set({ range, cursor: null, playing: false }),
  toggleTier: (t) =>
    set((s) => ({ tiers: (s.tiers.includes(t) ? s.tiers.filter((x) => x !== t) : [...s.tiers, t]).sort() })),
  setAoi: (aoi) => set({ aoi, drawing: false }),
  select: (selected) => set({ selected }),
  setDrawing: (drawing) => set({ drawing }),
  setBasemap: (basemap) => set({ basemap }),
  toggleOverlay: (o) =>
    set((s) => ({ overlays: s.overlays.includes(o) ? s.overlays.filter((x) => x !== o) : [...s.overlays, o] })),
  setCursor: (cursor) => set({ cursor }),
  setPlaying: (playing) => set({ playing }),
  setSmokeHour: (smokeHour) => set({ smokeHour }),
  reset: () => set({ ...DEFAULT_STATE, ...TRANSIENT }),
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
