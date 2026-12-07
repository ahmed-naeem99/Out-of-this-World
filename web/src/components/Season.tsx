import { useMemo, useState } from 'react';
import type { Season, SeasonFire, SeasonYear } from '../data/season';
import { TIER, formatLatLon } from '../lib/labels';
import { formatHa, summarize } from '../lib/seasonStats';

const day = (t: number) => new Date(t).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const dayYear = (t: number) => new Date(t).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const span = (f: SeasonFire) => (day(f.firstSeen) === day(f.lastSeen) ? day(f.firstSeen) : `${day(f.firstSeen)} to ${day(f.lastSeen)}`);
const title = (f: SeasonFire) => f.place ?? formatLatLon(f.lat, f.lon);

const TOP = 10;

/** Left rail in the "This season" view: the year at a glance and its largest fires. */
export function SeasonPanel({
  season, years, status, onYear, onPick, onClose,
}: {
  season: Season | null;
  years: SeasonYear[];
  status: 'loading' | 'ready' | 'error';
  onYear: (y: number) => void;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const sum = useMemo(() => (season ? summarize(season.fires) : null), [season]);
  const [all, setAll] = useState(false);
  const partial = season?.trackedSince && season.trackedSince > Date.UTC(season.year, 0, 2);

  return (
    <section className="panel analytics season" aria-label="This season">
      <header className="analytics-head">
        <div>
          <h2 className="season-title">This season</h2>
          {years.length > 1 ? (
            <label className="season-year">
              <span className="visually-hidden">Year</span>
              <select value={season?.year ?? ''} onChange={(e) => onYear(Number(e.target.value))}>
                {years.map((y) => <option key={y.year} value={y.year}>{y.year}</option>)}
              </select>
            </label>
          ) : (
            season && <p className="season-sub">{season.year}</p>
          )}
        </div>
        <button className="btn quiet" onClick={onClose}>Back to live map</button>
      </header>

      {status === 'loading' && !season && <p className="muted" role="status">Loading the season</p>}
      {status === 'error' && <p className="form-error" role="alert">Couldn't load the season. Try again in a minute.</p>}

      {season && sum && (
        <>
          {partial && <p className="season-note">Tracked since {dayYear(season.trackedSince!)}.</p>}
          <dl className="season-stats">
            <div><dt>Fires</dt><dd>{sum.fires.toLocaleString()}</dd></div>
            <div><dt>Confirmed</dt><dd>{sum.confirmed.toLocaleString()}</dd></div>
            <div><dt>Pixel area</dt><dd>{formatHa(sum.areaHa)}</dd></div>
          </dl>

          {sum.weeks.length > 0 && <WeekBars weeks={sum.weeks} />}

          <fieldset className="group">
            <legend>By province</legend>
            <ul className="season-provs">
              {sum.provinces.slice(0, 8).map((p) => (
                <li key={p.prov}><span>{p.prov}</span><span>{p.fires.toLocaleString()} {p.fires === 1 ? 'fire' : 'fires'}</span><span>{formatHa(p.areaHa)}</span></li>
              ))}
            </ul>
          </fieldset>

          <fieldset className="group">
            <legend>Largest fires</legend>
            {season.fires.length === 0 ? (
              <p className="muted">No fires yet this season.</p>
            ) : (
              <ol className="season-list">
                {(all ? season.fires : season.fires.slice(0, TOP)).map((f) => (
                  <li key={f.id}>
                    <button onClick={() => onPick(f.id)} aria-label={`${title(f)}, ${formatHa(f.areaHa)}, ${span(f)}`}>
                      <i className="lg-dot" style={{ background: TIER[f.tier].color }} aria-hidden="true" />
                      <span className="sl-name">{title(f)}</span>
                      <span className="sl-area">{formatHa(f.areaHa)}</span>
                      <span className="sl-dates">{span(f)}</span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
            {season.fires.length > TOP && (
              <button className="btn quiet" onClick={() => setAll(!all)}>{all ? 'Show the largest 10' : `Show all ${season.fires.length.toLocaleString()}`}</button>
            )}
          </fieldset>
          <p className="fine">Pixel area counts satellite pixels with fire. It is not a mapped burned area.</p>
        </>
      )}
    </section>
  );
}

function WeekBars({ weeks }: { weeks: { start: number; t1: number; t2: number; t3: number }[] }) {
  const max = Math.max(1, ...weeks.map((w) => w.t1 + w.t2 + w.t3));
  const H = 40;
  return (
    <figure className="season-weeks">
      <svg viewBox={`0 0 ${weeks.length * 10} ${H}`} preserveAspectRatio="none" role="img"
        aria-label={`Fires by week started, ${weeks.length} weeks, busiest week ${max} fires`}>
        {weeks.map((w, i) => {
          let y = H;
          return ([3, 2, 1] as const).map((t) => {
            const n = w[`t${t}`];
            const h = (n / max) * (H - 2);
            y -= h;
            return n ? <rect key={`${w.start}-${t}`} x={i * 10 + 1} width={8} y={y} height={h} fill={TIER[t].color} /> : null;
          });
        })}
      </svg>
      <figcaption>Fires by week they started{weeks.length > 1 ? `, ${day(weeks[0]!.start)} to ${day(weeks[weeks.length - 1]!.start)}` : ''}</figcaption>
    </figure>
  );
}

/** Right drawer for one season fire; works weeks after it left the live map. */
export function SeasonCard({ fire, onClose, onLive }: { fire: SeasonFire; onClose: () => void; onLive: (liveId: string) => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {
      /* clipboard blocked: the URL bar still has the link */
    }
  };
  return (
    <aside className="panel drawer" aria-label="Season fire">
      <header className="drawer-head">
        <div>
          <span className="chip solid" style={{ background: TIER[fire.tier].color }}>Highest: {TIER[fire.tier].label}</span>
          <h2>{title(fire)}</h2>
          {fire.place && <p className="coords-line">{formatLatLon(fire.lat, fire.lon)}</p>}
        </div>
        <button className="icon-btn" aria-label="Close season fire" onClick={onClose}>
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </button>
      </header>

      {fire.record && (
        <section className="d-section record" aria-label="Official record">
          <p className="rec-title">Matches agency fire <strong>{fire.record.fire_id}</strong>{fire.record.name ? ` (${fire.record.name})` : ''}{fire.record.agency ? `, ${fire.record.agency}` : ''}</p>
          {fire.record.size_ha != null && <p className="rec-meta">Final size {formatHa(fire.record.size_ha)}.</p>}
        </section>
      )}

      <dl className="facts">
        <div><dt>First seen</dt><dd>{dayYear(fire.firstSeen)}</dd></div>
        <div><dt>Last seen</dt><dd>{dayYear(fire.lastSeen)}</dd></div>
        <div><dt>Highest score</dt><dd>{Math.round(fire.score)} of 100</dd></div>
        <div><dt>Detections</dt><dd>{fire.nDet.toLocaleString()}<small>most in any 8 days</small></dd></div>
        <div><dt>Pixel area</dt><dd>{formatHa(fire.areaHa)}<small>pixels with fire, not a perimeter</small></dd></div>
        <div><dt>Peak fire power</dt><dd>{fire.frp == null ? 'Not reported' : `${fire.frp.toLocaleString()} MW`}</dd></div>
      </dl>

      <div className="drawer-actions">
        {fire.live ? (
          <button className="btn primary" onClick={() => onLive(fire.live!)}>Show live details</button>
        ) : (
          <span className="muted">No longer on the live map (older than 8 days).</span>
        )}
        <button className="btn" onClick={copy}>{copied ? 'Link copied' : 'Copy link'}</button>
      </div>
    </aside>
  );
}
