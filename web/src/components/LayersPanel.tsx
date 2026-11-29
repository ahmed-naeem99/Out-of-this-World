import { useEffect, useRef, useState } from 'react';
import type { Mode } from '../data/types';
import type { Overlay } from '../lib/url';
import { useApp } from '../state/store';

export const OVERLAY_INFO: Record<Overlay, { label: string; detail: string; liveOnly: boolean }> = {
  smoke: { label: 'Smoke forecast', detail: 'Environment Canada FireWork, next 48 h', liveOnly: true },
  imagery: { label: 'Satellite imagery', detail: 'Live GOES every 10 min; daily true colour for past fires', liveOnly: false },
  danger: { label: 'Fire danger', detail: "Today's national rating (CWFIS)", liveOnly: true },
  burned: { label: 'Burned areas', detail: 'Hotspot-derived fire perimeters (CWFIS)', liveOnly: true },
  radar: { label: 'Rain radar', detail: 'Environment Canada, last 10 min', liveOnly: true },
  wind: { label: 'Wind', detail: 'Animated surface wind (Open-Meteo)', liveOnly: false },
};

export function LayersPanel({ mode }: { mode: Mode }) {
  const { overlays, toggleOverlay, smokeHour, setSmokeHour } = useApp();
  const [open, setOpen] = useState(false);
  const [smokePlay, setSmokePlay] = useState(false);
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

  useEffect(() => {
    if (!smokePlay) return;
    const t = window.setInterval(() => {
      const s = useApp.getState();
      s.setSmokeHour(s.smokeHour >= 48 ? 0 : s.smokeHour + 3);
    }, 900);
    return () => window.clearInterval(t);
  }, [smokePlay]);

  const active = overlays.filter((o) => mode === 'live' || !OVERLAY_INFO[o].liveOnly).length;

  return (
    <div className="layers" ref={ref}>
      <button className="mc-btn" aria-haspopup="dialog" aria-expanded={open} aria-label={active ? `Layers (${active} on)` : 'Layers'} onClick={() => setOpen(!open)}>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5M3 17l9 5 9-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        </svg>
        <span>Layers</span>
        {active > 0 && <span className="mc-count" aria-hidden="true">{active}</span>}
      </button>
      {open && (
        <div className="popover layers-pop" role="dialog" aria-label="Map layers">
          <p className="pop-title">Map layers</p>
          <ul>
            {(Object.keys(OVERLAY_INFO) as Overlay[]).map((o) => {
              const info = OVERLAY_INFO[o];
              const unavailable = info.liveOnly && mode === 'replay';
              return (
                <li key={o}>
                  <label className={`layer-row ${unavailable ? 'is-off' : ''}`}>
                    <span>
                      {info.label}
                      <small>{unavailable ? 'Live only: not available for past fires' : info.detail}</small>
                    </span>
                    <input type="checkbox" role="switch" className="toggle" checked={overlays.includes(o) && !unavailable} disabled={unavailable} onChange={() => toggleOverlay(o)} />
                  </label>
                  {o === 'smoke' && overlays.includes('smoke') && !unavailable && (
                    <div className="smoke-time">
                      <button className="btn quiet" onClick={() => setSmokePlay(!smokePlay)} aria-label={smokePlay ? 'Pause smoke forecast' : 'Play smoke forecast'}>
                        {smokePlay ? 'Pause' : 'Play'}
                      </button>
                      <input type="range" min={0} max={48} step={3} value={smokeHour} aria-label="Smoke forecast hour"
                        aria-valuetext={`${smokeHour} hours ahead`} onChange={(e) => { setSmokePlay(false); setSmokeHour(Number(e.target.value)); }} />
                      <span>{smokeHour === 0 ? 'Now' : `+${smokeHour} h`}</span>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
