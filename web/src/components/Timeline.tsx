import { useEffect, useId, useMemo } from 'react';
import { histogram } from '../lib/mapgeo';
import { formatUtc } from '../lib/time';
import { useApp } from '../state/store';

interface Props { items: { t: number }[]; since: number; until: number }

const BINS = 72;
const TICK_MS = 80;
const FULL_PLAY_MS = 16_000; // the whole range plays in ~16 s

export function Timeline({ items, since, until }: Props) {
  const { cursor, playing, setCursor, setPlaying } = useApp();
  const id = useId();
  const bins = useMemo(() => histogram(items, since, until, BINS), [items, since, until]);
  const max = Math.max(1, ...bins);
  const at = cursor ?? until;
  const frac = until > since ? (at - since) / (until - since) : 1;

  useEffect(() => {
    if (!playing) return;
    const step = ((until - since) * TICK_MS) / FULL_PLAY_MS;
    const timer = window.setInterval(() => {
      const s = useApp.getState();
      const next = (s.cursor ?? since) + step;
      if (next >= until) {
        s.setCursor(null);
        s.setPlaying(false);
      } else s.setCursor(next);
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [playing, since, until]);

  const toggle = () => {
    if (playing) return setPlaying(false);
    if (cursor === null || cursor >= until) setCursor(since);
    setPlaying(true);
  };

  return (
    <section className="timeline panel" aria-label="Timeline">
      <button className="tl-play" onClick={toggle} aria-label={playing ? 'Pause' : 'Play the time range'}>
        {playing ? (
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor" /></svg>
        ) : (
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z" fill="currentColor" /></svg>
        )}
      </button>
      <div className="tl-track">
        <svg className="tl-bars" viewBox={`0 0 ${BINS} 20`} preserveAspectRatio="none" aria-hidden="true">
          {bins.map((v, i) => (
            <rect key={i} x={i + 0.1} width={0.8} y={20 - (v ? 1.5 + (v / max) * 18.5 : 0.4)} height={v ? 1.5 + (v / max) * 18.5 : 0.4}
              className={i / BINS <= frac ? 'past' : 'future'} />
          ))}
        </svg>
        <label htmlFor={`${id}-r`} className="visually-hidden">Time shown on the map</label>
        <input
          id={`${id}-r`}
          type="range"
          min={since}
          max={until}
          step={(until - since) / 500 || 1}
          value={at}
          aria-valuetext={formatUtc(at)}
          onChange={(e) => {
            setPlaying(false);
            const v = Number(e.target.value);
            setCursor(v >= until - (until - since) / 500 ? null : v);
          }}
        />
        <div className="tl-ends" aria-hidden="true">
          <span>{formatUtc(since).replace(' UTC', '')}</span>
          <span>{formatUtc(until).replace(' UTC', '')}</span>
        </div>
      </div>
      <div className="tl-now">
        <strong>{cursor === null ? 'Latest' : formatUtc(at).replace(/^\w+ /, '').replace(' UTC', '')}</strong>
        {cursor !== null && (
          <button className="btn quiet" onClick={() => { setPlaying(false); setCursor(null); }}>Jump to latest</button>
        )}
      </div>
    </section>
  );
}
