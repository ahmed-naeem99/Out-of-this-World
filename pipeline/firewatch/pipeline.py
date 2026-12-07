"""Live and replay runs."""

from __future__ import annotations

import json
import time
from collections.abc import Callable
from pathlib import Path

import pandas as pd

from . import detections as D
from .export import build_payload, iso, write_json
from .firms import FirmsClient, fetch_all
from .places import Places
from .records import Records
from .region import Region
from .season import run_season
from .sensors import SENSOR_IDS, SENSORS
from .static_mask import StaticMask
from .wind import fetch_wind_grid, grid_points

CANADA_BBOX = (-141, 41, -52, 84)
STORE_DAYS = 8
FETCH_DAYS = 2
WIND_MAX_AGE_S = 3 * 3600  # Open-Meteo free tier: refresh the wind field at most every 3 h
ALGORITHM_VERSION = "2.1.0"
OFFLINE_AFTER_S = 7 * 86400  # a feed with no Canadian detections this long is reported offline


def update_sensor_state(path: Path, store: pd.DataFrame, now: int) -> dict:
    """Remember when each feed last delivered a detection (the store keeps only 8 days).
    `since` is when we started watching, so a fresh deployment never reports a feed offline."""
    path = Path(path)
    state = json.loads(path.read_text()) if path.exists() else {}
    for s in SENSOR_IDS:
        entry = state.setdefault(s, {"last_seen": None, "since": now})
        rows = store[store.sensor == s]
        if len(rows):
            latest = int(rows.t.max())
            entry["last_seen"] = max(entry["last_seen"] or 0, latest)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(state, separators=(",", ":"), sort_keys=True))
    return state


def _sensor_status(
    df: pd.DataFrame,
    statuses: dict[str, tuple[str, str | None]],
    state: dict | None = None,
    now: int | None = None,
) -> list[dict]:
    out = []
    for s in SENSOR_IDS:
        rows = df[df.sensor == s]
        status, error = statuses.get(s, ("ok" if len(rows) else "empty", None))
        if state and now is not None and status != "down" and not len(rows):
            entry = state.get(s, {})
            quiet_since = entry.get("last_seen") or entry.get("since", now)
            if now - quiet_since >= OFFLINE_AFTER_S:
                status = "offline"
        out.append(
            {
                "id": s,
                "label": SENSORS[s].label,
                "status": status,
                "rows": int(len(rows)),
                "latest_detection": iso(int(rows.t.max())) if len(rows) else None,
                "error": error,
            }
        )
    return out


def _meta(mode, now, days, sensors, extra=None) -> dict:
    m = {
        "mode": mode,
        "generated_at": iso(now),
        "window": {"from": iso(now - days * 86400), "to": iso(now)},
        "bbox": list(CANADA_BBOX),
        "algorithm_version": ALGORITHM_VERSION,
        "sensors": sensors,
    }
    if extra:
        m.update(extra)
    return m


def refresh_wind(path: Path, now: int, fetch: Callable[[], dict] | None = None) -> dict | None:
    """Return the cached wind field, refreshing it when older than WIND_MAX_AGE_S.
    Wind is decoration: any failure keeps the old field (or none) and never fails the run."""
    path = Path(path)
    cached = json.loads(path.read_text()) if path.exists() else None
    if cached and now - cached.get("fetched_at", 0) < WIND_MAX_AGE_S:
        return cached
    try:
        lats, lons = grid_points(step=4)
        fresh = (fetch or (lambda: fetch_wind_grid(lats, lons)))()
        fresh["fetched_at"] = now
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(fresh, separators=(",", ":")))
        return fresh
    except Exception as exc:  # noqa: BLE001
        print(f"warning: wind refresh failed ({type(exc).__name__}); keeping previous field")
        return cached


def run_live(
    client: FirmsClient,
    store_path: Path,
    out_dir: Path,
    mask: StaticMask,
    now: int | None = None,
    places: Places | None = None,
    region: Region | None = None,
    wind_fetch: Callable[[], dict] | None = None,
) -> dict:
    now = int(now if now is not None else time.time())
    out_dir = Path(out_dir)
    # config errors (bad key, rejected day range) raise here and fail the run
    results = fetch_all(client, CANADA_BBOX, SENSOR_IDS, days=FETCH_DAYS)

    store = D.load(store_path)
    for r in results:
        if r.frame is not None and len(r.frame):
            store = D.merge(store, r.frame)
    store = D.prune(store, now, STORE_DAYS)
    if region is not None:  # coverage is Canada; the FIRMS box also covers the US border strip
        store = region.filter(store)
    D.save(store, store_path)

    statuses = {r.sensor: (r.status, r.error) for r in results}
    # state files sit beside the store: CI persists that whole folder on the `data` branch
    state = update_sensor_state(Path(store_path).parent / "sensors.json", store, now)
    payload = build_payload(store, mask, now=now, mode="live", days=STORE_DAYS, places=places)
    extra = {"events": len(payload["events"]["id"])}
    meta = _meta("live", now, STORE_DAYS, _sensor_status(store, statuses, state, now), extra)
    write_json(out_dir / "live" / "latest.json", payload)
    write_json(out_dir / "live" / "meta.json", meta)
    run_season(Path(store_path).parent, out_dir, payload, now)
    wind = refresh_wind(Path(store_path).parent / "wind.json", now, wind_fetch)
    if wind:
        write_json(out_dir / "live" / "wind.json", wind)
    return meta


# ------------------------------------------------------------------ replays
def load_replay_csvs(src: Path) -> pd.DataFrame:
    frames = []
    for sensor in SENSOR_IDS:
        for name in (f"{sensor}.csv.gz", f"{sensor}.csv"):
            path = Path(src) / name
            if path.exists():
                frames.append(D.from_firms_frame(pd.read_csv(path, dtype=str), sensor))
                break
    if not frames:
        return D.empty()
    return D.merge(D.empty(), pd.concat(frames, ignore_index=True))


def run_replay(
    config: dict,
    src: Path,
    out_dir: Path,
    mask: StaticMask,
    places: Places | None = None,
    region: Region | None = None,
) -> dict:
    """Score one historic week (data/replays/<id>) exactly like live data."""
    now = int(pd.Timestamp(config["window_end"]).timestamp())
    days = int(config.get("days", 8))
    df = D.prune(load_replay_csvs(src), now, days)
    df = df[df.t <= now]
    w, s, e, n = config["bbox"]
    df = df[df.lat.between(s, n) & df.lon.between(w, e)].reset_index(drop=True)
    if region is not None:
        df = region.filter(df)
    nfdb = Path(src) / "nfdb.csv"
    records = Records.from_csv(nfdb) if nfdb.exists() else Records.empty()
    payload = build_payload(
        df, mask, now=now, mode="replay", days=days, places=places, records=records
    )
    extra = {
        "events": len(payload["events"]["id"]),
        "replay": {k: config[k] for k in ("id", "title", "summary", "bbox")},
    }
    meta = _meta("replay", now, days, _sensor_status(df, {}), extra)
    out = Path(out_dir) / "replays"
    write_json(out / f"{config['id']}.json", payload)
    write_json(out / f"{config['id']}.meta.json", meta)
    wind = Path(src) / "wind.json"
    if wind.exists():
        write_json(out / f"{config['id']}.wind.json", json.loads(wind.read_text()))
    return meta


def run_all_replays(root: Path, out_dir: Path, mask: StaticMask, places=None, region=None) -> list:
    index = json.loads((Path(root) / "index.json").read_text())
    metas = [run_replay(c, Path(root) / c["id"], out_dir, mask, places, region) for c in index]
    write_json(Path(out_dir) / "replays" / "index.json", index)
    return metas
