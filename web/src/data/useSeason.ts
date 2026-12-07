import { useEffect, useState } from 'react';
import { loadSeason, loadSeasonYears, type Season, type SeasonYear } from './season';

/** Loads the season list and one year's fires, only while the season view is open. */
export function useSeason(open: boolean) {
  const [years, setYears] = useState<SeasonYear[]>([]);
  const [year, setYear] = useState<number | null>(null);
  const [season, setSeason] = useState<Season | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    if (!open) return;
    let alive = true;
    loadSeasonYears()
      .then((ys) => {
        if (!alive) return;
        setYears(ys);
        setYear((y) => y ?? ys[0]?.year ?? null);
        if (!ys.length) setStatus('ready');
      })
      .catch(() => alive && setStatus('error'));
    return () => {
      alive = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open || year === null) return;
    let alive = true;
    setStatus('loading');
    loadSeason(year)
      .then((s) => {
        if (!alive) return;
        setSeason(s);
        setStatus('ready');
      })
      .catch(() => alive && setStatus('error'));
    return () => {
      alive = false;
    };
  }, [open, year]);

  return { years, season: open ? season : null, status, setYear };
}
