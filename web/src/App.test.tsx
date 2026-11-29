import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { clearCache } from './data/load';
import { useApp } from './state/store';
import { meta, payload } from './test/fixtures';

vi.mock('./components/MapView', () => ({
  MapView: (p: { events: unknown[]; raw: unknown[]; activity: unknown[]; layer: string; until: number }) => (
    <div data-testid="map" data-events={p.events.length} data-raw={p.raw.length} data-activity={p.activity.length} data-layer={p.layer} data-until={p.until} />
  ),
}));

const REPLAY = { id: 'fort-mcmurray-2016', title: 'Fort McMurray, May 2016', summary: 'The Horse River fire.', bbox: [-120, 52, -105, 60] as [number, number, number, number] };
const INDEX = [{ ...REPLAY, window_end: '2025-08-17T23:59:59Z', days: 8 }];

const empty = () => {
  const p = payload({ mode: 'live', generated_at: new Date().toISOString() });
  p.t0 = Math.floor(Date.now() / 1000) - 8 * 86400;
  for (const k of Object.keys(p.events)) (p.events as Record<string, unknown[]>)[k] = [];
  for (const k of Object.keys(p.raw)) (p.raw as Record<string, unknown[]>)[k] = [];
  p.breakdown = {};
  return p;
};
const liveMeta = (generated = new Date().toISOString()) => meta({ mode: 'live', generated_at: generated, replay: undefined });

function mockFetch(routes: Record<string, unknown | (() => unknown)>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const path = String(input).split('?')[0]!;
    const hit = Object.entries(routes).find(([k]) => path.endsWith(k));
    if (!hit) return new Response('not found', { status: 404 });
    const body = typeof hit[1] === 'function' ? (hit[1] as () => unknown)() : hit[1];
    return new Response(JSON.stringify(body), { status: 200 });
  });
}

const replayRoutes = {
  'replays/index.json': INDEX,
  'replays/fort-mcmurray-2016.json': payload(),
  'replays/fort-mcmurray-2016.meta.json': meta({ replay: REPLAY }),
};

beforeEach(() => {
  clearCache();
  useApp.getState().reset();
  document.title = 'FireWatch';
});

describe('App', () => {
  it('loads a past fire and shows its fires in range with a banner', async () => {
    window.history.replaceState(null, '', '/?replay=fort-mcmurray-2016&range=24h');
    useApp.getState().hydrate();
    mockFetch(replayRoutes);
    render(<App />);
    expect(await screen.findByText(/fires in view/)).toBeInTheDocument();
    expect(screen.getByTestId('map')).toHaveAttribute('data-events', '2');
    expect(screen.getByRole('status', { name: '' })).toBeTruthy();
    expect(screen.getByText(/The Horse River fire\./)).toBeInTheDocument();
    // pixels of the visible fires are handed to the map for the glow layers
    expect(Number(screen.getByTestId('map').getAttribute('data-activity'))).toBeGreaterThan(0);
  });

  it('switches to the raw layer', async () => {
    window.history.replaceState(null, '', '/?replay=fort-mcmurray-2016&range=24h');
    useApp.getState().hydrate();
    mockFetch(replayRoutes);
    render(<App />);
    await screen.findByText(/fires in view/);
    await userEvent.click(screen.getByRole('radio', { name: 'Raw detections' }));
    expect(screen.getByTestId('map')).toHaveAttribute('data-layer', 'raw');
    expect(screen.getByText(/detections in view/)).toBeInTheDocument();
    expect(window.location.search).toContain('layer=raw');
  });

  it('the timeline playhead moves the map back in time', async () => {
    window.history.replaceState(null, '', '/?replay=fort-mcmurray-2016&range=7d');
    useApp.getState().hydrate();
    mockFetch(replayRoutes);
    render(<App />);
    await screen.findByText(/fires in view/);
    expect(screen.getByTestId('map')).toHaveAttribute('data-events', '3');
    act(() => useApp.getState().setCursor(Date.parse('2025-08-15T13:00:00Z')));
    // 'b' (burning since Aug 12) and 'c' (Aug 15) had started by then; 'a' (Aug 17) had not
    expect(screen.getByTestId('map')).toHaveAttribute('data-events', '2');
    expect(screen.getByTestId('map')).toHaveAttribute('data-until', String(Date.parse('2025-08-15T13:00:00Z')));
  });

  it('offers a past fire when live has no fires', async () => {
    mockFetch({ ...replayRoutes, 'live/latest.json': empty(), 'live/meta.json': liveMeta() });
    render(<App />);
    expect(await screen.findByText(/No validated fires in this area/)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'See a past fire: Fort McMurray, May 2016' }));
    await waitFor(() => expect(useApp.getState().replayId).toBe('fort-mcmurray-2016'));
    expect(await screen.findByText(/The Horse River fire\./)).toBeInTheDocument();
    expect(window.location.search).toContain('replay=fort-mcmurray-2016');
  });

  it('asks for live data with a cache-busting query so it is never stale', async () => {
    const f = mockFetch({ ...replayRoutes, 'live/latest.json': empty(), 'live/meta.json': liveMeta('2026-11-29T01:00:00Z') });
    render(<App />);
    await screen.findByText(/No validated fires in this area/);
    const urls = f.mock.calls.map((c) => String(c[0]));
    expect(urls.find((u) => u.includes('live/meta.json'))).toMatch(/\?v=\d+/);
    expect(urls.find((u) => u.includes('live/latest.json'))).toContain('?v=2026-11-29T01%3A00%3A00Z');
  });

  it('picks up a new pipeline run while the page is open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let generated = new Date().toISOString();
    let events = empty();
    mockFetch({ ...replayRoutes, 'live/latest.json': () => events, 'live/meta.json': () => liveMeta(generated) });
    render(<App />);
    await screen.findByText(/No validated fires in this area/);
    const next = payload({ mode: 'live', generated_at: new Date().toISOString() });
    next.t0 = Math.floor(Date.now() / 1000) - 8 * 86400;
    next.events.t = next.events.t.map(() => 8 * 24 * 60 - 30);
    next.events.first_seen = next.events.first_seen.map(() => 8 * 24 * 60 - 60);
    events = next;
    generated = new Date(Date.now() + 1000).toISOString();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2 * 60_000 + 50);
    });
    await waitFor(() => expect(screen.getByTestId('map')).toHaveAttribute('data-events', '3'));
    vi.useRealTimers();
  });

  it('explains a load failure and retries', async () => {
    const f = mockFetch({ 'replays/index.json': INDEX });
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Couldn.t load the latest fire data/);
    f.mockRestore();
    mockFetch({ ...replayRoutes, 'live/latest.json': empty(), 'live/meta.json': liveMeta() });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/No validated fires in this area/)).toBeInTheDocument();
  });

  it('puts the new-alert count in the tab title', async () => {
    window.history.replaceState(null, '', '/?replay=fort-mcmurray-2016');
    useApp.getState().hydrate();
    mockFetch(replayRoutes);
    render(<App />);
    await screen.findByText(/fires in view/);
    await waitFor(() => expect(document.title).toBe('(1) FireWatch'));
  });
});
