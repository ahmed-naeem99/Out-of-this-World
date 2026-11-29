import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Loaded, Source } from './load';

const deferred = () => {
  let resolve!: (v: Loaded) => void;
  const promise = new Promise<Loaded>((r) => (resolve = r));
  return { promise, resolve };
};
const loaded = (mode: 'live' | 'replay', id?: string, at = '2026-11-29T12:00:00Z') =>
  ({ meta: { mode, generated_at: at, replay: id ? { id } : undefined } }) as unknown as Loaded;

const pending: Record<string, ReturnType<typeof deferred>> = {};
let latest = '2026-11-29T12:00:00Z';
vi.mock('./load', () => ({
  loadSource: (source: string) => (pending[source] ??= deferred()).promise,
  latestGeneratedAt: () => Promise.resolve(latest),
}));

const { useDataset, LIVE_POLL_MS } = await import('./useDataset');

afterEach(() => {
  for (const k of Object.keys(pending)) delete pending[k];
  vi.useRealTimers();
});

describe('useDataset', () => {
  it('never reports the previous source as ready after switching', async () => {
    const { result, rerender } = renderHook(({ s }: { s: Source }) => useDataset(s), { initialProps: { s: 'live' as Source } });
    await act(async () => pending.live!.resolve(loaded('live')));
    expect(result.current.status).toBe('ready');
    rerender({ s: 'fort-mcmurray-2016' });
    // the very first render after the switch must not claim the live data is the replay
    expect(result.current.status).toBe('loading');
    expect(result.current.data).toBeNull();
    await act(async () => pending['fort-mcmurray-2016']!.resolve(loaded('replay', 'fort-mcmurray-2016')));
    expect(result.current.status).toBe('ready');
    expect(result.current.data?.meta.mode).toBe('replay');
  });

  it('a live refresh that finishes after switching to a replay is dropped', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { result, rerender } = renderHook(({ s }: { s: Source }) => useDataset(s), { initialProps: { s: 'live' as Source } });
    await act(async () => pending.live!.resolve(loaded('live')));
    latest = '2026-11-29T12:15:00Z'; // a new run is published
    delete pending.live; // the refresh will wait on a fresh deferred
    await act(async () => {
      vi.advanceTimersByTime(LIVE_POLL_MS);
    });
    await waitFor(() => expect(pending.live).toBeDefined());
    rerender({ s: 'nwt-2023' });
    await act(async () => pending['nwt-2023']!.resolve(loaded('replay', 'nwt-2023')));
    await act(async () => pending.live!.resolve(loaded('live', undefined, latest)));
    expect(result.current.data?.meta.mode).toBe('replay');
  });
});
