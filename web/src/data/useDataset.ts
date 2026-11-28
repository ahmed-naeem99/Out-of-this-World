import { useCallback, useEffect, useState } from 'react';
import { loadMode, type Loaded } from './load';
import type { Mode } from './types';

const LIVE_REFRESH_MS = 5 * 60_000;

export type DataState =
  | { status: 'loading'; data: Loaded | null }
  | { status: 'ready'; data: Loaded }
  | { status: 'error'; data: Loaded | null; error: string };

export function useDataset(mode: Mode) {
  const [state, setState] = useState<DataState>({ status: 'loading', data: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    // keep showing the previous data while the next set loads (never blank the map)
    setState((s) => ({ status: 'loading', data: s.data?.meta.mode === mode ? s.data : null }));
    loadMode(mode, { fresh: attempt > 0 })
      .then((data) => alive && setState({ status: 'ready', data }))
      .catch((e: unknown) => alive && setState((s) => ({ status: 'error', data: s.data, error: String(e) })));
    return () => {
      alive = false;
    };
  }, [mode, attempt]);

  useEffect(() => {
    if (mode !== 'live') return;
    const id = window.setInterval(() => {
      loadMode('live', { fresh: true })
        .then((data) => setState((s) => (s.data?.meta.generated_at === data.meta.generated_at ? s : { status: 'ready', data })))
        .catch(() => undefined);
    }, LIVE_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [mode]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  return { ...state, retry };
}
