import { useEffect, useRef, useState } from 'react';
import { loadReplayIndex } from '../data/load';
import type { ReplayInfo } from '../data/types';
import { useApp } from '../state/store';

export function PastFires() {
  const { mode, replayId, setReplay, season, setSeason } = useApp();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<ReplayInfo[]>([]);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    loadReplayIndex().then(setItems);
  }, []);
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

  const current = items.find((r) => r.id === replayId);
  const pick = (id: string | null) => {
    setReplay(id);
    setOpen(false);
  };
  const pickSeason = () => {
    setReplay(null);
    setSeason(true);
    setOpen(false);
  };

  return (
    <div className="past" ref={ref}>
      <button className={`nav-btn ${mode === 'replay' || season ? 'is-on' : ''}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 12a9 9 0 1 0 3-6.7M3 4v4h4M12 7v5l3 2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span>{current ? current.title : season ? 'This season' : 'Past fires'}</span>
      </button>
      {open && (
        <div className="popover past-pop" role="menu" aria-label="Past fires">
          <button role="menuitemradio" aria-checked={mode === 'live' && !season} className="past-item" onClick={() => pick(null)}>
            <span className="past-title">Live now</span>
            <span className="past-sum">Current detections, updated about every 15 minutes.</span>
          </button>
          <button role="menuitemradio" aria-checked={mode === 'live' && season} className="past-item" onClick={pickSeason}>
            <span className="past-title">This season</span>
            <span className="past-sum">Every fire this year, including ones that have gone out.</span>
          </button>
          {items.map((r) => (
            <button key={r.id} role="menuitemradio" aria-checked={replayId === r.id} className="past-item" onClick={() => pick(r.id)}>
              <span className="past-title">{r.title}</span>
              <span className="past-sum">{r.summary}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
