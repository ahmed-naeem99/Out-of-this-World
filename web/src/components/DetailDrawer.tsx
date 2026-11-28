import type { Detection, FireEvent, WireBreakdown } from '../data/types';
import { describeBreakdown } from '../lib/breakdown';
import { CONF, FAMILY_LABELS, SENSOR_LABELS, TIER, formatLatLon, tierLabel } from '../lib/labels';
import { formatUtc, relative } from '../lib/time';
import { useApp } from '../state/store';

const SEGMENT_COLORS: Record<string, string> = {
  viirs: '#a02019',
  modis: '#c4402a',
  landsat: '#e07a4a',
  extra_detections: '#f0b08a',
  multi_sensor: '#f5c9a8',
  triple_pass: '#fadcc4',
};

interface Props { event: FireEvent; breakdown: WireBreakdown; detections: Detection[]; now: number }

export function DetailDrawer({ event: e, breakdown, detections, now }: Props) {
  const select = useApp((s) => s.select);
  const b = describeBreakdown(breakdown, e.score);
  const scale = Math.max(100, b.rawTotal);
  const title = e.place ?? formatLatLon(e.lat, e.lon);
  const firms = `https://firms.modaps.eosdis.nasa.gov/map/#d:24hrs;@${e.lon.toFixed(3)},${e.lat.toFixed(3)},11.0z`;
  const tierColor = e.tier > 0 ? TIER[e.tier as 1 | 2 | 3].color : '#8a8585';
  const shownDetections = [...detections].sort((a, c) => c.t - a.t).slice(0, 12);

  return (
    <aside className="panel drawer" aria-label="Fire details">
      <header className="drawer-head">
        <div>
          <span className="chip solid" style={{ background: tierColor }}>{tierLabel(e.tier)}</span>
          <h2>{title}</h2>
          {e.place && <p className="coords-line">{formatLatLon(e.lat, e.lon)}</p>}
        </div>
        <button className="icon-btn" aria-label="Close details" onClick={() => select(null)}>
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      <div className="score-block">
        <p className="score">
          <strong>{Math.round(e.score)}</strong>
          <span>/100 confidence</span>
        </p>
        <div className="evidence-bar" aria-hidden="true">
          {b.segments.map((s) => (
            <span key={s.key} style={{ width: `${(s.points / scale) * 100}%`, background: SEGMENT_COLORS[s.key] ?? '#ddd' }} />
          ))}
          <i className="hundred" style={{ left: `${(100 / scale) * 100}%` }} />
        </div>
        <ul className="evidence" aria-label="Score breakdown">
          {b.segments.map((s) => (
            <li key={s.key}>
              <span className="dot" style={{ background: SEGMENT_COLORS[s.key] ?? '#ddd' }} aria-hidden="true" />
              <span className="ev-label">
                {s.label}
                {s.detail && <small>{s.detail}</small>}
              </span>
              <span className="ev-points">+{s.points.toFixed(0)}</span>
            </li>
          ))}
        </ul>
        {b.capped && <p className="note">Total {b.rawTotal.toFixed(0)}, capped at 100.</p>}
        {b.modisPrimary && <p className="note">No VIIRS pass yet, so MODIS is the primary sensor for this score.</p>}
        {b.penaltyNote && <p className="note warn">{b.penaltyNote}</p>}
      </div>

      <dl className="facts">
        <div><dt>First seen</dt><dd>{relative(e.firstSeen, now)}<small>{formatUtc(e.firstSeen)}</small></dd></div>
        <div><dt>Latest detection</dt><dd>{relative(e.t, now)}<small>{formatUtc(e.t)}</small></dd></div>
        <div><dt>Detections</dt><dd>{e.nDet.toLocaleString()}</dd></div>
        <div><dt>Satellites</dt><dd>{e.families.map((f) => FAMILY_LABELS[f] ?? f).join(', ')}</dd></div>
        {e.frp != null && <div><dt>Peak fire power</dt><dd>{e.frp.toFixed(1)} MW</dd></div>}
      </dl>

      {shownDetections.length > 0 && (
        <details className="detections">
          <summary>Latest detections ({detections.length.toLocaleString()})</summary>
          <table>
            <thead><tr><th>Satellite</th><th>Time (UTC)</th><th>Confidence</th></tr></thead>
            <tbody>
              {shownDetections.map((d, i) => (
                <tr key={i}>
                  <td>{SENSOR_LABELS[d.sensor] ?? d.sensor}</td>
                  <td>{formatUtc(d.t).replace(' UTC', '')}</td>
                  <td>{CONF[d.conf].label}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}

      <a className="ext" href={firms} target="_blank" rel="noreferrer">Open in NASA FIRMS</a>
    </aside>
  );
}
