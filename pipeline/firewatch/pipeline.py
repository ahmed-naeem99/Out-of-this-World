"""Live and replay runs."""

from __future__ import annotations

import time
from pathlib import Path

import pandas as pd

from . import detections as D
from .export import build_payload, iso, write_json
from .firms import FirmsClient, fetch_all
from .places import Places
from .sensors import SENSOR_IDS, SENSORS
from .static_mask import StaticMask

CANADA_BBOX = (-141, 41, -52, 84)
STORE_DAYS = 8
FETCH_DAYS = 2
ALGORITHM_VERSION = "2.0.0"

REPLAY_ANCHOR = "2025-08-17T23:59:59Z"
REPLAY_FILES = {
    "viirs_snpp": "VIIRS_SNPP_NRT",
    "viirs_noaa20": "VIIRS_NOAA20_NRT",
    "viirs_noaa21": "VIIRS_NOAA21_NRT",
    "modis_data": "MODIS_NRT",
    "landsat_data": "LANDSAT_NRT",
}
# Points injected by the old seed_demo_data.py; never real NASA data (AUDIT C5).
SYNTHETIC_POINTS = {
    (59.123, -111.456),
    (57.001, -111.401),
    (61.5, -120.0),
    (59.124, -111.457),
    (59.122, -111.455),
    (59.12, -111.46),
}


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


def run_live(
    client: FirmsClient,
    store_path: Path,
    out_dir: Path,
    mask: StaticMask,
    now: int | None = None,
    places: Places | None = None,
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
    D.save(store, store_path)

    sensors = []
    for r in results:
        rows = store[store.sensor == r.sensor]
        sensors.append(
            {
                "id": r.sensor,
                "label": SENSORS[r.sensor].label,
                "status": r.status,
                "rows": int(len(rows)),
                "latest_detection": iso(int(rows.t.max())) if len(rows) else None,
                "error": r.error,
            }
        )
    payload = build_payload(store, mask, now=now, mode="live", days=STORE_DAYS, places=places)
    meta = _meta("live", now, STORE_DAYS, sensors, {"events": len(payload["events"]["id"])})
    write_json(out_dir / "live" / "latest.json", payload)
    write_json(out_dir / "live" / "meta.json", meta)
    return meta


def load_replay_csvs(src: Path) -> pd.DataFrame:
    frames = []
    for stem, sensor in REPLAY_FILES.items():
        path = Path(src) / f"{stem}.csv"
        if path.exists():
            frames.append(D.from_firms_frame(pd.read_csv(path, dtype=str), sensor))
    if not frames:
        return D.empty()
    df = D.merge(D.empty(), pd.concat(frames, ignore_index=True))
    synthetic = [
        (round(a, 3), round(b, 3)) in SYNTHETIC_POINTS for a, b in zip(df.lat, df.lon, strict=True)
    ]
    return df[~pd.Series(synthetic, index=df.index)].reset_index(drop=True)


def run_replay(src: Path, out_dir: Path, mask: StaticMask, places: Places | None = None) -> dict:
    now = int(pd.Timestamp(REPLAY_ANCHOR).timestamp())
    df = load_replay_csvs(src)
    days = 8
    df = D.prune(df, now, days)
    payload = build_payload(df, mask, now=now, mode="replay", days=days, places=places)
    sensors = [
        {
            "id": s,
            "label": SENSORS[s].label,
            "status": "ok" if (df.sensor == s).any() else "empty",
            "rows": int((df.sensor == s).sum()),
            "latest_detection": iso(int(df[df.sensor == s].t.max()))
            if (df.sensor == s).any()
            else None,
            "error": None,
        }
        for s in SENSOR_IDS
    ]
    meta = _meta("replay", now, days, sensors, {"events": len(payload["events"]["id"])})
    write_json(Path(out_dir) / "replay" / "2025-08.json", payload)
    write_json(Path(out_dir) / "replay" / "meta.json", meta)
    return meta
