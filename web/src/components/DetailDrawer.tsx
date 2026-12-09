import { useState } from 'react';
import type { Detection, FireEvent, WireBreakdown } from '../data/types';
import { describeBreakdown } from '../lib/breakdown';
import { compass, smokeLabel } from '../lib/context';
import { CONF, FAMILY_LABELS, SENSOR_LABELS, TIER, formatLatLon, tierLabel } from '../lib/labels';
import { formatUtc, relative } from '../lib/time';
import { useApp } from '../state/store';
import { GrowthChart } from './GrowthChart';
import { useFireContext } from './useFireContext';

const SEGMENT_COLORS: Record<string, string> = {
  viirs: '#a02019',
  modis: '#c4402a',
  landsat: '#e07a4a',
  extra_detections: '#f0b08a',
  multi_sensor: '#f5c9a8',
  triple_pass: '#fadcc4',
};

interface Props {
  event: FireEvent;
  breakdown: WireBreakdown;
  detections: Detection[];
  now: number;
  t0?: number;
  /** set for past fires: weather comes from the archive and live-only sections are hidden */
  historic?: boolean;
}

const fmtHa = (ha: number) => `${Math.round(ha).toLocaleString()} ha`;
const fmtDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function DetailDrawer({ event: e, breakdown, detections, now, t0 = 0, historic = false }: Props) {
  const select = useApp((s) => s.select);
  const [copied, setCopied] = useState(false);
  const b = describeBreakdown(breakdown, e.score);
  const scale = Math.max(100, b.rawTotal);
  const title = e.place ?? formatLatLon(e.lat, e.lon);
  const firms = `https://firms.modaps.eosdis.nasa.gov/map/#d:24hrs;@${e.lon.toFixed(3)},${e.lat.toFixed(3)},11.0z`;
  const tierColor = e.tier > 0 ? TIER[e.tier as 1 | 2 | 3].color : '#8a8585';
  const shownDetections = [...detections].sort((a, c) => c.t - a.t).slice(0, 12);
  const shape = breakdown.shape;
  const record = breakdown.record ?? null;
  const ctx = useFireContext(e.lat, e.lon, historic ? e.t : null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked: the address bar still has the link */
    }
  };

  return (
    <aside className="panel drawer" aria-label="Fire details">
      <header className="drawer-head">
        <div>
          {/* tinted label: white text on the orange and amber brand colours fails contrast */}
          <span className={`chip ${e.tier ? `t${e.tier}` : ''}`}><i className="chip-dot" style={{ background: tierColor }} aria-hidden="true" />{tierLabel(e.tier)}</span>
          <h2>{title}</h2>
          {e.place && <p className="coords-line">{formatLatLon(e.lat, e.lon)}</p>}
        </div>
        <button className="icon-btn" aria-label="Close details" onClick={() => select(null)}>
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      <section className="d-section record" aria-label="Official record">
        {record ? (
          <>
            <p className="rec-title">
              Matches agency fire <strong>{record.fire_id}</strong>
              {record.name ? ` (${record.name})` : ''}, {record.agency}
            </p>
            <p className="rec-meta">
              Reported {fmtDate(record.start)}. Final size {fmtHa(record.size_ha)}
              {record.cause ? `. Cause: ${record.cause}` : ''}. {record.km} km from this hotspot.
            </p>
          </>
        ) : (
          <p className="rec-meta">
            {historic
              ? 'No matching record in the National Fire Database.'
              : 'Not matched to an agency record. Agencies publish active-fire lists during fire season.'}
          </p>
        )}
      </section>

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

      {shape && (
        <section className="d-section" aria-label="Growth">
          <h3>Growth</h3>
          {shape.spread ? (
            <p className="spread">
              Moving <strong>{shape.spread.direction}</strong> at about <strong>{shape.spread.km_per_day} km/day</strong>
            </p>
          ) : (
            <p className="muted">Not enough days of detections to estimate spread yet.</p>
          )}
          <GrowthChart series={shape.series} t0={t0} />
        </section>
      )}

      <section className="d-section" aria-label="Conditions">
        <h3>{historic ? 'Weather at the time' : 'Conditions now'}</h3>
        {ctx.conditions.state === 'loading' && <p className="muted">Loading weather…</p>}
        {ctx.conditions.state === 'error' && <p className="muted">Weather is unavailable right now.</p>}
        {ctx.conditions.state === 'ready' && (
          <>
            <dl className="facts wx">
              <div><dt>Wind</dt><dd>{ctx.conditions.value.windKmh} km/h from {compass(ctx.conditions.value.windFrom)}
                {ctx.conditions.value.gustKmh ? <small>gusts {ctx.conditions.value.gustKmh} km/h</small> : null}</dd></div>
              <div><dt>Humidity</dt><dd>{ctx.conditions.value.humidity}%
                {ctx.conditions.value.humidity < 30 ? <small>dry: fire spreads easily</small> : null}</dd></div>
              <div><dt>Temperature</dt><dd>{ctx.conditions.value.temperature} °C</dd></div>
              {ctx.danger && (
                <div><dt>Fire danger</dt><dd>{ctx.danger.state === 'ready' ? (ctx.danger.value ?? 'Not rated today') : ctx.danger.state === 'loading' ? '…' : 'Unavailable'}</dd></div>
              )}
            </dl>
            <ol className="outlook" aria-label={historic ? 'Wind through the day' : 'Wind outlook, next 24 hours'}>
              {ctx.conditions.value.outlook.map(([t, kmh, from]) => (
                <li key={t}>
                  <span className="arrow" style={{ transform: `rotate(${from + 180}deg)` }} aria-hidden="true">↑</span>
                  <span>{kmh}</span>
                  <small>{t.slice(11, 13)}h</small>
                </li>
              ))}
            </ol>
          </>
        )}
        <p className="fuel">
          Fuel: {ctx.fuel.state === 'ready' ? (ctx.fuel.value ?? 'unknown') : ctx.fuel.state === 'loading' ? '…' : 'unavailable'}
        </p>
      </section>

      {ctx.smoke && (
        <section className="d-section" aria-label="Smoke forecast">
          <h3>Smoke forecast here</h3>
          {ctx.smoke.state === 'loading' && <p className="muted">Loading smoke forecast…</p>}
          {ctx.smoke.state === 'error' && <p className="muted">Smoke forecast is unavailable right now.</p>}
          {ctx.smoke.state === 'ready' && (
            <p>
              {smokeLabel(ctx.smoke.value.now ?? 0)} now ({Math.round(ctx.smoke.value.now ?? 0)} µg/m³). Peak in the next 48 h:{' '}
              <strong>{Math.round(ctx.smoke.value.peak)} µg/m³</strong> around {formatUtc(Date.parse(ctx.smoke.value.peakTime))}.
            </p>
          )}
        </section>
      )}

      {breakdown.nearby && breakdown.nearby.length > 0 && (
        <section className="d-section" aria-label="Nearby communities">
          <h3>Nearby communities</h3>
          <ul className="nearby">
            {breakdown.nearby.map((n) => (
              <li key={n.name}>
                <span>{n.name}</span>
                <span>{n.km} km {n.direction}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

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

      <div className="drawer-actions">
        <button className="btn" onClick={copy}>{copied ? 'Link copied' : 'Copy link to this fire'}</button>
        <a className="ext" href={firms} target="_blank" rel="noreferrer">Open in NASA FIRMS</a>
      </div>
    </aside>
  );
}
