import { useEffect, useRef, useState } from 'react';
import type { Meta, Mode } from '../data/types';
import { replayLabel } from '../lib/labels';
import { isStale, relative } from '../lib/time';

const STATUS = { ok: 'Receiving', empty: 'No detections', down: 'Not responding', offline: 'No data for 7+ days' } as const;

export function StatusPill({ mode, meta, now, checkedAt = null }: { mode: Mode; meta: Meta | null; now: number; checkedAt?: number | null }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  if (!meta) return <span className="status is-loading">Loading data</span>;

  const generated = Date.parse(meta.generated_at);
  const stale = mode === 'live' && isStale(generated, now);
  const state = mode === 'replay' ? 'replay' : stale ? 'stale' : 'live';
  const title = state === 'replay' ? 'Replay' : state === 'stale' ? 'Data delayed' : 'Live';
  const sub = state === 'replay' ? replayLabel(meta.window.from, meta.window.to) : `Updated ${relative(generated, now)}`;
  const checked = checkedAt && mode === 'live' ? `Checked for new data ${relative(checkedAt, Math.max(now, checkedAt))}.` : null;

  return (
    <div className="status-wrap" ref={ref}>
      {/* the name starts with exactly the visible words (WCAG 2.5.3), so voice control can say them */}
      <button className={`status is-${state}`} aria-expanded={open} aria-haspopup="dialog" aria-label={`${title} ${sub}, satellite feed status`} onClick={() => setOpen(!open)}>
        <span className="pulse" aria-hidden="true" />
        <span className="status-title">{title}</span>{' '}
        <span className="status-sub">{sub}</span>
      </button>
      {open && (
        <div className="popover status-pop" role="dialog" aria-label="Satellite feeds">
          <p className="pop-title">Satellite feeds</p>
          <ul>
            {meta.sensors.map((s) => (
              <li key={s.id} className={`feed is-${s.status}`}>
                <span className="feed-name">{s.label}</span>
                <span className="feed-state">{STATUS[s.status]}</span>
                <span className="feed-latest">{s.latest_detection ? `latest ${relative(Date.parse(s.latest_detection), mode === 'replay' ? generated : now)}` : '—'}</span>
              </li>
            ))}
          </ul>
          <p className="pop-note">
            NASA publishes detections about three hours after each satellite pass. FireWatch checks for new data every 15 minutes.
          </p>
          {checked && <p className="pop-note">{checked}</p>}
          <p className="pop-note">Data: NASA FIRMS. Place names: GeoNames (CC BY 4.0).</p>
        </div>
      )}
    </div>
  );
}
