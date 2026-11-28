"""Fire shape and behaviour from its detections: outline, daily growth rings, spread,
and a per-satellite-pass growth series. All values are derived from satellite pixels
(what was hot), not mapped burned area."""

from __future__ import annotations

import numpy as np
import pandas as pd
from scipy.spatial import ConvexHull, QhullError

from .places import bearing_label

KM_PER_DEG_LAT = 110.574
PASS_GAP_S = 30 * 60  # detections from one sensor within 30 min belong to one overpass


def _corners(df: pd.DataFrame) -> np.ndarray:
    """Four corners of every detection's pixel footprint (lon, lat)."""
    lat = df["lat"].to_numpy(float)
    lon = df["lon"].to_numpy(float)
    half_lat = df["track"].to_numpy(float) / 2 / KM_PER_DEG_LAT
    half_lon = df["scan"].to_numpy(float) / 2 / (111.320 * np.cos(np.radians(lat)))
    pts = [
        np.column_stack([lon + sx * half_lon, lat + sy * half_lat])
        for sx in (-1, 1)
        for sy in (-1, 1)
    ]
    return np.vstack(pts)


def _hull(df: pd.DataFrame) -> list[list[float]]:
    pts = np.unique(np.round(_corners(df), 5), axis=0)
    try:
        h = ConvexHull(pts)
        ring = pts[h.vertices]
    except (QhullError, ValueError):
        ring = pts
    ring = np.vstack([ring, ring[:1]])
    return [[round(float(x), 4), round(float(y), 4)] for x, y in ring]


def _bearing(lat1, lon1, lat2, lon2) -> float:
    p1, p2 = np.radians(lat1), np.radians(lat2)
    dl = np.radians(lon2 - lon1)
    x = np.sin(dl) * np.cos(p2)
    y = np.cos(p1) * np.sin(p2) - np.sin(p1) * np.cos(p2) * np.cos(dl)
    return float(np.degrees(np.arctan2(x, y)) % 360)


def _km(lat1, lon1, lat2, lon2) -> float:
    dy = (lat2 - lat1) * KM_PER_DEG_LAT
    dx = (lon2 - lon1) * 111.320 * np.cos(np.radians((lat1 + lat2) / 2))
    return float(np.hypot(dx, dy))


def _passes(df: pd.DataFrame) -> np.ndarray:
    """Overpass id per row: same sensor, consecutive detections < 30 min apart."""
    order = df.sort_values(["sensor", "t"]).index
    pid = pd.Series(0, index=df.index)
    current, last_sensor, last_t = -1, None, None
    for i in order:
        s, t = df.at[i, "sensor"], int(df.at[i, "t"])
        if s != last_sensor or t - last_t > PASS_GAP_S:
            current += 1
        pid.at[i] = current
        last_sensor, last_t = s, t
    return pid.to_numpy()


def describe_event(df: pd.DataFrame) -> dict:
    df = df.sort_values("t").reset_index(drop=True)
    for col in ("scan", "track"):  # nominal VIIRS pixel when size is unknown
        df[col] = df[col].fillna(0.375) if col in df else 0.375
    day = pd.to_datetime(df["t"], unit="s", utc=True).dt.strftime("%Y-%m-%d")

    rings = []
    for d in sorted(day.unique()):
        rings.append({"day": d, "hull": _hull(df[day <= d])})

    spread = None
    days = sorted(day.unique())
    if len(days) >= 2:
        first, last = df[day == days[0]], df[day == days[-1]]
        elapsed = (last["t"].mean() - first["t"].mean()) / 86400
        dist = _km(first["lat"].mean(), first["lon"].mean(), last["lat"].mean(), last["lon"].mean())
        if elapsed >= 0.5 and dist >= 0.5:
            spread = {
                "direction": bearing_label(
                    _bearing(
                        first["lat"].mean(),
                        first["lon"].mean(),
                        last["lat"].mean(),
                        last["lon"].mean(),
                    )
                ),
                "bearing": round(
                    _bearing(
                        first["lat"].mean(),
                        first["lon"].mean(),
                        last["lat"].mean(),
                        last["lon"].mean(),
                    )
                ),
                "km_per_day": round(dist / elapsed, 1),
            }

    pid = _passes(df)
    pixel_ha = df["scan"].to_numpy(float) * df["track"].to_numpy(float) * 100
    key = np.round(df["lat"].to_numpy(), 3) * 1e4 + np.round(df["lon"].to_numpy(), 3)
    series, seen, area = [], set(), 0.0
    for p in sorted(set(pid), key=lambda q: df["t"][pid == q].min()):
        rows = np.flatnonzero(pid == p)
        for r in rows:
            if key[r] not in seen:
                seen.add(key[r])
                area += pixel_ha[r]
        frp = df["frp"].to_numpy()[rows]
        series.append(
            [
                int(df["t"].to_numpy()[rows].min()),
                int(len(rows)),
                round(float(np.nansum(frp)), 1),
                round(area),
            ]
        )
    return {"hull": rings[-1]["hull"], "rings": rings, "spread": spread, "series": series}
