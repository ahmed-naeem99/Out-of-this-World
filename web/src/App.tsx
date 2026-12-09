import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnalyticsPanel } from './components/AnalyticsPanel';
import { Bell } from './components/Bell';
import { LayerSwitch, Legend } from './components/Chrome';
import { DetailDrawer } from './components/DetailDrawer';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LayersPanel } from './components/LayersPanel';
import { MapView, type ShapeItem } from './components/MapView';
import { PastFires } from './components/PastFires';
import { StatusPill } from './components/StatusPill';
import { Timeline } from './components/Timeline';
import { loadReplayIndex } from './data/load';
import type { ConfLevel, Detection, ReplayInfo, Tier } from './data/types';
import { useDataset } from './data/useDataset';
import { newAlerts, readLastSeen, writeLastSeen } from './lib/bell';
import { filterEvents, filterRaw, sparkline, tierCounts } from './lib/filter';
import { detectionsOf, toGrid } from './lib/mapgeo';
import { RANGE_DAYS, RANGE_LONG, anchorFor, sinceFor } from './lib/time';
import { useApp } from './state/store';
import { AlertsMenu } from './components/AlertsMenu';
import { UnsubscribeNotice } from './components/UnsubscribeNotice';
import { getSupabase, supabaseEnabled } from './lib/supabase';
import { SeasonCard, SeasonPanel } from './components/Season';
import { useSeason } from './data/useSeason';

const ALL_TIERS = new Set<Tier>([1, 2, 3]);
const ALL_CONF = new Set<ConfLevel>([1, 2, 3]);
const BINS = { '6h': 24, '12h': 24, '24h': 24, '3d': 18, '7d': 28 } as const;
const H = 3_600_000;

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
  const source = s.mode === 'replay' && s.replayId ? s.replayId : 'live';
  const { status, data, retry, checkedAt, ...rest } = useDataset(source);
  const now = useNow(s.mode === 'live');
  const [seenTick, setSeenTick] = useState(0);
  const [replays, setReplays] = useState<ReplayInfo[]>([]);
  useEffect(() => {
    loadReplayIndex().then(setReplays);
  }, []);

  // Window of data for the current range (independent of the playhead)
  const base = useMemo(() => {
    if (!data) return null;
    const ds = data.dataset;
    const anchor = anchorFor(s.mode, ds.windowEnd, now);
    const since = sinceFor(s.range, anchor);
    const inRange = filterEvents(ds.events, { tiers: ALL_TIERS, since, until: anchor, bbox: s.aoi });
    const chosen = inRange.filter((e) => s.tiers.includes(e.tier as 1 | 2 | 3));
    const idx = new Set<number>();
    const shapes: ShapeItem[] = [];
    for (const e of chosen) {
      const b = ds.breakdown[e.id];
      b?.detections.forEach((i) => idx.add(i));
      if (b?.shape) shapes.push({ id: e.id, lat: e.lat, lon: e.lon, tier: e.tier, shape: b.shape });
    }
    const activity = detectionsOf(ds.raw, [...idx]).filter((d) => d.t >= since && d.t <= anchor);
    const rawInRange = filterRaw(ds.raw, { since, until: anchor, bbox: s.aoi, conf: ALL_CONF });
    return { anchor, since, inRange, chosen, activity, shapes, rawInRange };
  }, [data, s.mode, s.range, s.aoi, s.tiers, now]);

  // What the map shows at the playhead
  const view = useMemo(() => {
    if (!base || !data) return null;
    const until = Math.min(s.cursor ?? base.anchor, base.anchor);
    const since = until - RANGE_DAYS[s.range] * 24 * H;
    const atCursor = s.cursor === null;
    const events = atCursor ? base.chosen : filterEvents(base.chosen, { tiers: ALL_TIERS, since, until, bbox: null });
    const counts = tierCounts(atCursor ? base.inRange : filterEvents(base.inRange, { tiers: ALL_TIERS, since, until, bbox: null }));
    const raw = s.layer === 'raw' ? base.rawInRange.filter((d) => d.t <= until) : [];
    const spark = sparkline(s.layer === 'raw' ? base.rawInRange : base.chosen, base.since, base.anchor, BINS[s.range]);
    return { until, events, counts, raw, spark };
  }, [base, data, s.cursor, s.range, s.layer]);

  const alerts = useMemo(() => {
    if (!data || !base) return [];
    void seenTick;
    return newAlerts(data.dataset.events, { lastSeen: readLastSeen(s.mode), anchor: base.anchor, bbox: s.aoi });
  }, [data, base, s.mode, s.aoi, seenTick]);

  const markSeen = useCallback(() => {
    if (!base) return;
    writeLastSeen(s.mode, base.anchor);
    setSeenTick((t) => t + 1);
  }, [s.mode, base]);

  useEffect(() => {
    document.title = alerts.length ? `(${alerts.length}) FireWatch` : 'FireWatch';
  }, [alerts.length]);

  const wind = useMemo(() => (data?.wind ? toGrid(data.wind) : null), [data]);
  const seasonOn = s.season && s.mode === 'live';
  const seasonData = useSeason(seasonOn);
  const seasonFire = seasonOn ? (seasonData.season?.fires.find((f) => f.id === s.seasonFire) ?? null) : null;
  const selected = seasonOn ? null : (data?.dataset.events.find((e) => e.id === s.selected) ?? null);
  const breakdown = selected ? data?.dataset.breakdown[selected.id] : undefined;
  const highlight: Detection[] = useMemo(
    () => (breakdown && data ? detectionsOf(data.dataset.raw, breakdown.detections) : []),
    [breakdown, data],
  );

  const shown = s.layer === 'validated' ? (view?.events.length ?? 0) : (view?.raw.length ?? 0);
  const meta = data?.meta ?? null;
  const replay = s.mode === 'replay' ? meta?.replay : undefined;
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
          <StatusPill mode={s.mode} meta={meta} now={now} checkedAt={checkedAt} />
          <PastFires />
          <LayerSwitch layer={s.layer} />
          {supabaseEnabled && <AlertsMenu load={getSupabase} aoi={s.aoi} />}
          <Bell alerts={alerts} now={base?.anchor ?? now} onSeen={markSeen} />
        </div>
      </header>

      <main className="stage">
        {supabaseEnabled && <UnsubscribeNotice load={getSupabase} />}
        <ErrorBoundary fallback={<p className="map-error" role="alert">The map stopped working. Reload the page to try again.</p>}>
          <MapView
            events={seasonOn ? [] : (view?.events ?? [])}
            raw={seasonOn ? [] : (view?.raw ?? [])}
            activity={!seasonOn && s.layer === 'validated' ? (base?.activity ?? []) : []}
            shapes={!seasonOn && s.layer === 'validated' ? (base?.shapes ?? []) : []}
            season={seasonData.season?.fires}
            seasonSelected={seasonFire}
            onSelectSeason={s.selectSeasonFire}
            highlight={highlight}
            layer={s.layer}
            basemap={s.basemap}
            mode={s.mode}
            selected={selected}
            aoi={s.aoi}
            drawing={s.drawing}
            t0={data?.dataset.t0 ?? 0}
            until={view?.until ?? now}
            overlays={s.overlays}
            smokeHour={s.smokeHour}
            wind={wind}
            onSelect={s.select}
            onDrawn={s.setAoi}
          />
        </ErrorBoundary>

        {replay && (
          <div className="banner" role="status">
            <span className="long">
              <strong>{replay.title}.</strong> {replay.summary} Real NASA satellite data, replayed.
            </span>
            <span className="short">{replay.title}</span>
            <button className="btn on-dark" onClick={() => s.setReplay(null)}>Back to live</button>
          </div>
        )}

        <div id="panel" className="left-rail">
          {seasonOn ? (
            <SeasonPanel season={seasonData.season} years={seasonData.years} status={seasonData.status}
              onYear={(y) => { s.selectSeasonFire(null); seasonData.setYear(y); }} onPick={s.selectSeasonFire} onClose={() => s.setSeason(false)} />
          ) : (
            <AnalyticsPanel counts={view?.counts ?? { 1: 0, 2: 0, 3: 0 }} shown={shown} spark={view?.spark ?? []} unit={s.layer === 'validated' ? 'fires' : 'detections'} />
          )}

          {status === 'error' && (
            <div className="panel notice" role="alert">
              <p>Couldn't load the latest fire data. Check your connection and try again.</p>
              <button className="btn primary" onClick={retry}>Try again</button>
              <small className="debug">{'error' in rest ? String(rest.error) : ''}</small>
            </div>
          )}

          {!seasonOn && status === 'ready' && shown === 0 && s.cursor === null && (
            <div className="panel notice">
              <p>
                {s.layer === 'validated' ? 'No validated fires in this area' : 'No detections in this area'} in the last {RANGE_LONG[s.range]}.
                {RANGE_DAYS[s.range] < 7 ? ' Try a longer time range.' : ''}
              </p>
              <div className="row-actions">
                {s.mode === 'live' && replays[0] && (
                  <button className="btn primary" onClick={() => s.setReplay(replays[0]!.id)}>See a past fire: {replays[0].title}</button>
                )}
                {s.aoi && <button className="btn" onClick={() => s.setAoi(null)}>Clear area</button>}
              </div>
            </div>
          )}
        </div>

        <LayersPanel mode={s.mode} />

        {base && !seasonOn && (
          <Timeline items={s.layer === 'raw' ? base.rawInRange : base.activity.length ? base.activity : base.rawInRange} since={base.since} until={base.anchor} />
        )}

        {seasonFire && (
          <SeasonCard fire={seasonFire} onClose={() => s.selectSeasonFire(null)} onLive={(id) => { s.setSeason(false); s.select(id); }} />
        )}
        {selected && breakdown && (
          <DetailDrawer
            event={selected}
            breakdown={breakdown}
            detections={highlight}
            now={base?.anchor ?? now}
            t0={data?.dataset.t0 ?? 0}
            historic={s.mode === 'replay'}
          />
        )}
        <Legend layer={seasonOn ? 'validated' : s.layer} season={seasonOn} />
        {status === 'loading' && !data && <div className="loading" role="status">Loading fire data</div>}
      </main>
    </div>
  );
}
