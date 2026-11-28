import { useEffect, useRef, useState } from 'react';
import type { FireEvent } from '../data/types';
import { formatLatLon, tierLabel } from '../lib/labels';
import { relative } from '../lib/time';
import { useApp } from '../state/store';

export function Bell({ alerts, now, onSeen }: { alerts: FireEvent[]; now: number; onSeen: () => void }) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState<FireEvent[]>([]);
  const select = useApp((s) => s.select);
  const ref = useRef<HTMLDivElement>(null);
  const n = alerts.length;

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

  const toggle = () => {
    if (!open) {
      setShown(alerts); // keep the list visible after the badge clears
      onSeen();
    }
    setOpen(!open);
  };

  return (
    <div className="bell" ref={ref}>
      <button
        className="icon-btn bell-btn"
        aria-label={n === 0 ? 'No new alerts' : `${n} new ${n === 1 ? 'alert' : 'alerts'}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 16V11a6 6 0 1112 0v5l1.5 2h-15L6 16zM10 20a2 2 0 004 0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        </svg>
        {n > 0 && <span className="badge">{n}</span>}
      </button>
      {open && (
        <div className="popover bell-pop" role="menu" aria-label="New alerts">
          <p className="pop-title">New since your last look</p>
          {shown.length === 0 ? (
            <p className="pop-empty">No new Confirmed or Active fires in this area.</p>
          ) : (
            <ul>
              {shown.map((e) => (
                <li key={e.id}>
                  <button
                    role="menuitem"
                    className="alert-item"
                    onClick={() => {
                      select(e.id);
                      setOpen(false);
                    }}
                  >
                    <span className={`chip t${e.tier}`}>{tierLabel(e.tier)}</span>
                    <span className="alert-place">{e.place ?? formatLatLon(e.lat, e.lon)}</span>
                    <span className="alert-time">first seen {relative(e.firstSeen, now)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
