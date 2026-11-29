import { useCallback, useEffect, useRef, useState } from 'react';
import { latestGeneratedAt, loadSource, type Loaded, type Source } from './load';

/** How often an open page checks for a new pipeline run (the pipeline publishes every ~15 min). */
export const LIVE_POLL_MS = 2 * 60_000;

export type DataState =
  | { status: 'loading'; data: Loaded | null }
  | { status: 'ready'; data: Loaded }
  | { status: 'error'; data: Loaded | null; error: string };

export function useDataset(source: Source) {
  const [state, setState] = useState<DataState>({ status: 'loading', data: null });
  const [attempt, setAttempt] = useState(0);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const current = useRef<string | null>(null);
  current.current = state.data?.meta.generated_at ?? null;

  useEffect(() => {
    let alive = true;
    // keep showing the previous data while the next set loads (never blank the map)
    setState((s) => ({ status: 'loading', data: s.data && sourceOf(s.data) === source ? s.data : null }));
    loadSource(source, { fresh: attempt > 0 })
      .then((data) => {
        if (!alive) return;
        setState({ status: 'ready', data });
        setCheckedAt(Date.now());
      })
      .catch((e: unknown) => alive && setState((s) => ({ status: 'error', data: s.data, error: String(e) })));
    return () => {
      alive = false;
    };
  }, [source, attempt]);

  // Live: poll the tiny meta file; download the data only when a new run has been published.
  useEffect(() => {
    if (source !== 'live') return;
    const tick = async () => {
      try {
        const latest = await latestGeneratedAt();
        setCheckedAt(Date.now());
        if (current.current && current.current !== latest) {
          const data = await loadSource('live', { fresh: true });
          setState({ status: 'ready', data });
        }
      } catch {
        /* offline: keep what we have; the status pill shows its age */
      }
    };
    const id = window.setInterval(tick, LIVE_POLL_MS);
    const onFocus = () => document.visibilityState === 'visible' && tick();
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [source]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  return { ...state, retry, checkedAt };
}

const sourceOf = (d: Loaded) => (d.meta.mode === 'live' ? 'live' : (d.meta.replay?.id ?? 'replay'));
