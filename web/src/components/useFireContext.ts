import { useEffect, useState } from 'react';
import { fetchConditions, fetchDanger, fetchFuel, fetchSmoke, type Conditions, type Smoke } from '../lib/context';

type Slot<T> = { state: 'loading' } | { state: 'ready'; value: T } | { state: 'error' };

export interface FireContext {
  conditions: Slot<Conditions>;
  smoke: Slot<Smoke> | null;
  danger: Slot<string | null> | null;
  fuel: Slot<string | null>;
}

const LOADING = { state: 'loading' } as const;

/** Fetches live context for one fire. Past fires get archive weather and fuel only. */
export function useFireContext(lat: number, lon: number, historicAt: number | null): FireContext {
  const live = historicAt === null;
  const [ctx, setCtx] = useState<FireContext>(() => ({
    conditions: LOADING, smoke: live ? LOADING : null, danger: live ? LOADING : null, fuel: LOADING,
  }));

  useEffect(() => {
    const ac = new AbortController();
    setCtx({ conditions: LOADING, smoke: live ? LOADING : null, danger: live ? LOADING : null, fuel: LOADING });
    const run = <K extends keyof FireContext, T>(key: K, p: Promise<T>) =>
      p
        .then((value) => !ac.signal.aborted && setCtx((c) => ({ ...c, [key]: { state: 'ready', value } })))
        .catch(() => !ac.signal.aborted && setCtx((c) => ({ ...c, [key]: { state: 'error' } })));
    run('conditions', fetchConditions(lat, lon, historicAt ?? undefined, ac.signal));
    run('fuel', fetchFuel(lat, lon, ac.signal));
    if (live) {
      run('smoke', fetchSmoke(lat, lon, ac.signal));
      run('danger', fetchDanger(lat, lon, ac.signal));
    }
    return () => ac.abort();
  }, [lat, lon, historicAt, live]);

  return ctx;
}
