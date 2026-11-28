import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnalyticsPanel } from './components/AnalyticsPanel';
import { Bell } from './components/Bell';
import { LayerSwitch, Legend, ModeSwitch } from './components/Chrome';
import { DetailDrawer } from './components/DetailDrawer';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MapView } from './components/MapView';
import { StatusPill } from './components/StatusPill';
import type { ConfLevel, Detection, Tier } from './data/types';
import { useDataset } from './data/useDataset';
import { newAlerts, readLastSeen, writeLastSeen } from './lib/bell';
import { filterEvents, filterRaw, sparkline, tierCounts } from './lib/filter';
import { replayLabel } from './lib/labels';
import { RANGE_DAYS, RANGE_LABELS, anchorFor, formatUtc, sinceFor } from './lib/time';
import { useApp } from './state/store';

const ALL_TIERS = new Set<Tier>([1, 2, 3]);
const ALL_CONF = new Set<ConfLevel>([1, 2, 3]);
const BINS = { '24h': 24, '3d': 18, '7d': 28 } as const;

function useNow(live: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [live]);
  return now;
}

export default function App() {
  const s = useApp();
  const { status, data, retry, ...rest } = useDataset(s.mode);
  const now = useNow(s.mode === 'live');
  const [seenTick, setSeenTick] = useState(0);

  const view = useMemo(() => {
    if (!data) return null;
    const ds = data.dataset;
    const anchor = anchorFor(s.mode, ds.windowEnd, now);
    const since = sinceFor(s.range, anchor);
    const inWindow = filterEvents(ds.events, { tiers: ALL_TIERS, since, until: anchor, bbox: s.aoi });
    const events = inWindow.filter((e) => s.tiers.includes(e.tier as 1 | 2 | 3));
    const raw = s.layer === 'raw' ? filterRaw(ds.raw, { since, until: anchor, bbox: s.aoi, conf: ALL_CONF }) : [];
    const spark = sparkline(s.layer === 'raw' ? raw : events, since, anchor, BINS[s.range]);
    return { anchor, since, events, raw, counts: tierCounts(inWindow), spark };
  }, [data, s.mode, s.range, s.aoi, s.tiers, s.layer, now]);

  const alerts = useMemo(() => {
    if (!data || !view) return [];
    void seenTick;
    return newAlerts(data.dataset.events, { lastSeen: readLastSeen(s.mode), anchor: view.anchor, bbox: s.aoi });
  }, [data, view, s.mode, s.aoi, seenTick]);

  const markSeen = useCallback(() => {
    if (!view) return;
    writeLastSeen(s.mode, view.anchor);
    setSeenTick((t) => t + 1);
  }, [s.mode, view]);

  useEffect(() => {
    document.title = alerts.length ? `(${alerts.length}) FireWatch` : 'FireWatch';
  }, [alerts.length]);

  const selected = data?.dataset.events.find((e) => e.id === s.selected) ?? null;
  const breakdown = selected ? data?.dataset.breakdown[selected.id] : undefined;
  const highlight: Detection[] = useMemo(
    () => (breakdown && data ? breakdown.detections.map((i) => data.dataset.raw[i]).filter((d): d is Detection => !!d) : []),
    [breakdown, data],
  );

  const shown = s.layer === 'validated' ? (view?.events.length ?? 0) : (view?.raw.length ?? 0);
  const meta = data?.meta ?? null;
  const theme = s.layer === 'raw' ? 'theme-raw' : 'theme-validated';

  return (
    <div className={`app ${theme}`} data-ready={status === 'ready' ? 'true' : 'false'}>
      <a className="skip" href="#panel">Skip to filters</a>
      <header className="navbar">
        <div className="brand">
          <img src={`${import.meta.env.BASE_URL}mark-sand.png`} alt="" width="34" height="31" />
          <div>
            <h1>FireWatch</h1>
            <p className="tagline">{s.layer === 'validated' ? 'Validated wildfire alerts for Canada' : 'Raw satellite detections, unfiltered'}</p>
          </div>
        </div>
        <div className="nav-controls">
          <StatusPill mode={s.mode} meta={meta} now={now} />
          <ModeSwitch mode={s.mode} />
          <LayerSwitch layer={s.layer} />
          <Bell alerts={alerts} now={view?.anchor ?? now} onSeen={markSeen} />
        </div>
      </header>

      <main className="stage">
        <ErrorBoundary fallback={<p className="map-error" role="alert">The map stopped working. Reload the page to try again.</p>}>
        <MapView
          events={view?.events ?? []}
          raw={view?.raw ?? []}
          highlight={highlight}
          layer={s.layer}
          basemap={s.basemap}
          selected={selected}
          aoi={s.aoi}
          drawing={s.drawing}
          onSelect={s.select}
          onDrawn={s.setAoi}
        />
        </ErrorBoundary>

        {s.mode === 'replay' && meta && (
          <div className="banner" role="status">
            <span className="long">
              Replaying the {replayLabel(meta.window.from, meta.window.to)} fire week, real NASA data. Times count back from {formatUtc(Date.parse(meta.window.to))}.
            </span>
            <span className="short">Replay of {replayLabel(meta.window.from, meta.window.to)}</span>
            <button className="btn on-dark" onClick={() => s.setMode('live')}>Back to live</button>
          </div>
        )}

        <div id="panel" className="left-rail">
          <AnalyticsPanel counts={view?.counts ?? { 1: 0, 2: 0, 3: 0 }} shown={shown} spark={view?.spark ?? []} unit={s.layer === 'validated' ? 'fires' : 'detections'} />

          {status === 'error' && (
            <div className="panel notice" role="alert">
              <p>Couldn't load the latest fire data. Check your connection and try again.</p>
              <button className="btn primary" onClick={retry}>Try again</button>
              <small className="debug">{'error' in rest ? String(rest.error) : ''}</small>
            </div>
          )}

          {status === 'ready' && shown === 0 && (
            <div className="panel notice">
              <p>
                {s.layer === 'validated' ? 'No validated fires in this area' : 'No detections in this area'} in the last {RANGE_LABELS[s.range]}.
                {s.mode === 'live' && RANGE_DAYS[s.range] < 7 ? ' Try a longer time range.' : ''}
              </p>
              <div className="row-actions">
                {s.mode === 'live' && <button className="btn primary" onClick={() => s.setMode('replay')}>Show the Aug 2025 replay</button>}
                {s.aoi && <button className="btn" onClick={() => s.setAoi(null)}>Clear area</button>}
              </div>
            </div>
          )}
        </div>

        {selected && breakdown && <DetailDrawer event={selected} breakdown={breakdown} detections={highlight} now={view?.anchor ?? now} />}
        <Legend layer={s.layer} />
        {status === 'loading' && !data && <div className="loading" role="status">Loading fire data</div>}
      </main>
    </div>
  );
}
