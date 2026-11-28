import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { clearCache } from './data/load';
import { useApp } from './state/store';
import { meta, payload } from './test/fixtures';

vi.mock('./components/MapView', () => ({
  MapView: (p: { events: unknown[]; raw: unknown[]; layer: string }) => (
    <div data-testid="map" data-events={p.events.length} data-raw={p.raw.length} data-layer={p.layer} />
  ),
}));

const empty = () => {
  const p = payload({ mode: 'live', generated_at: new Date().toISOString() });
  p.t0 = Math.floor(Date.now() / 1000) - 8 * 86400;
  for (const k of Object.keys(p.events)) (p.events as Record<string, unknown[]>)[k] = [];
  for (const k of Object.keys(p.raw)) (p.raw as Record<string, unknown[]>)[k] = [];
  p.breakdown = {};
  return p;
};

function mockFetch(routes: Record<string, unknown>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    const hit = Object.entries(routes).find(([k]) => url.endsWith(k));
    if (!hit) return new Response('not found', { status: 404 });
    return new Response(JSON.stringify(hit[1]), { status: 200 });
  });
}

beforeEach(() => {
  clearCache();
  useApp.getState().reset();
  document.title = 'FireWatch';
});

describe('App', () => {
  it('loads replay data and shows the fires in range', async () => {
    window.history.replaceState(null, '', '/?mode=replay&range=24h');
    useApp.getState().hydrate();
    mockFetch({ 'replay/2025-08.json': payload(), 'replay/meta.json': meta() });
    render(<App />);
    expect(await screen.findByText(/fires in view/)).toBeInTheDocument();
    expect(screen.getByTestId('map')).toHaveAttribute('data-events', '2');
    expect(screen.getByText(/Replaying the Aug 10–17, 2025 fire week/)).toBeInTheDocument();
  });

  it('switches to the raw layer', async () => {
    window.history.replaceState(null, '', '/?mode=replay&range=24h');
    useApp.getState().hydrate();
    mockFetch({ 'replay/2025-08.json': payload(), 'replay/meta.json': meta() });
    render(<App />);
    await screen.findByText(/fires in view/);
    await userEvent.click(screen.getByRole('radio', { name: 'Raw detections' }));
    expect(screen.getByTestId('map')).toHaveAttribute('data-layer', 'raw');
    expect(screen.getByText(/detections in view/)).toBeInTheDocument();
    expect(window.location.search).toContain('layer=raw');
  });

  it('offers the replay when live has no fires', async () => {
    mockFetch({
      'live/latest.json': empty(),
      'live/meta.json': meta({ mode: 'live', generated_at: new Date().toISOString() }),
      'replay/2025-08.json': payload(),
      'replay/meta.json': meta(),
    });
    render(<App />);
    expect(await screen.findByText(/No validated fires in this area/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show the Aug 2025 replay' }));
    await waitFor(() => expect(useApp.getState().mode).toBe('replay'));
    expect(await screen.findByText(/Replaying the Aug 10–17, 2025 fire week/)).toBeInTheDocument();
  });

  it('explains a load failure and retries', async () => {
    const f = mockFetch({});
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Couldn.t load the latest fire data/);
    f.mockRestore();
    mockFetch({ 'live/latest.json': empty(), 'live/meta.json': meta({ mode: 'live', generated_at: new Date().toISOString() }) });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/No validated fires in this area/)).toBeInTheDocument();
  });

  it('puts the new-alert count in the tab title', async () => {
    window.history.replaceState(null, '', '/?mode=replay');
    useApp.getState().hydrate();
    mockFetch({ 'replay/2025-08.json': payload(), 'replay/meta.json': meta() });
    render(<App />);
    await screen.findByText(/fires in view/);
    await waitFor(() => expect(document.title).toBe('(1) FireWatch'));
  });
});
