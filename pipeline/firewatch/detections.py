"""Normalised detection table and the rolling on-disk store."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from .confidence import normalize
from .sensors import SENSORS

COLUMNS = ["sensor", "family", "lat", "lon", "t", "conf_raw", "conf", "frp", "scan", "track"]
KEY = ["sensor", "lat", "lon", "t"]
_DTYPES = {
    "lat": float,
    "lon": float,
    "t": "int64",
    "conf": float,
    "frp": float,
    "scan": float,
    "track": float,
}
# nominal pixel size (km) when FIRMS gives none or gives it in sensor units (Landsat)
_DEFAULT_PIXEL_KM = {"viirs": 0.375, "modis": 1.0, "landsat": 0.03, "goes": 2.0}


_EPOCH = pd.Timestamp("1970-01-01", tz="UTC")


def to_epoch_seconds(when: pd.Series) -> pd.Series:
    """Resolution-independent (pandas 2 uses ns, pandas 3 may use us/ms)."""
    return ((when - _EPOCH) // pd.Timedelta(seconds=1)).astype("int64")


def empty() -> pd.DataFrame:
    return pd.DataFrame({c: pd.Series(dtype=_DTYPES.get(c, object)) for c in COLUMNS})


def from_firms_frame(raw: pd.DataFrame, sensor_id: str) -> pd.DataFrame:
    """FIRMS CSV (read with dtype=str) -> normalised rows. Invalid rows are dropped."""
    if raw is None or raw.empty:
        return empty()
    sensor = SENSORS[sensor_id]
    lat = pd.to_numeric(raw.get("latitude"), errors="coerce")
    lon = pd.to_numeric(raw.get("longitude"), errors="coerce")
    hhmm = pd.to_numeric(raw.get("acq_time"), errors="coerce")
    hours, minutes = hhmm // 100, hhmm % 100
    date = pd.to_datetime(raw.get("acq_date"), format="%Y-%m-%d", errors="coerce", utc=True)
    valid_time = hours.between(0, 23) & minutes.between(0, 59)
    when = date + pd.to_timedelta(
        hours.where(valid_time) * 60 + minutes.where(valid_time), unit="m"
    )
    frp = (
        pd.to_numeric(raw["frp"], errors="coerce")
        if "frp" in raw
        else pd.Series(np.nan, index=raw.index)
    )
    conf_raw = (
        raw["confidence"].astype(str).str.strip()
        if "confidence" in raw
        else pd.Series("", index=raw.index)
    )

    pixel = _DEFAULT_PIXEL_KM[sensor.family]
    if sensor.family == "landsat" or "scan" not in raw:
        scan = pd.Series(pixel, index=raw.index)
        track = pd.Series(pixel, index=raw.index)
    else:
        scan = pd.to_numeric(raw["scan"], errors="coerce").fillna(pixel)
        track = pd.to_numeric(raw.get("track", scan), errors="coerce").fillna(pixel)
        if sensor.family == "goes":  # GOES scan/track are pixel indices, not km
            scan = track = pd.Series(pixel, index=raw.index)
    out = pd.DataFrame(
        {
            "sensor": sensor_id,
            "family": sensor.family,
            "lat": lat,
            "lon": lon,
            "t": when,
            "conf_raw": conf_raw,
            "conf": conf_raw.map(normalize),
            "frp": frp.astype(float),
            "scan": scan.astype(float),
            "track": track.astype(float),
        }
    )
    ok = out.lat.between(-90, 90) & out.lon.between(-180, 180) & out.t.notna()
    out = out[ok].copy()
    out["t"] = to_epoch_seconds(out["t"])
    return out[COLUMNS].astype(_DTYPES).reset_index(drop=True)


def merge(old: pd.DataFrame, new: pd.DataFrame) -> pd.DataFrame:
    parts = [p for p in (old, new) if p is not None and not p.empty]
    if not parts:
        return empty()
    both = pd.concat(parts, ignore_index=True)
    return both.drop_duplicates(subset=KEY, keep="last").reset_index(drop=True).astype(_DTYPES)


def prune(df: pd.DataFrame, now: int, days: float) -> pd.DataFrame:
    return df[df.t > now - int(days * 86400)].reset_index(drop=True)


def save(df: pd.DataFrame, path: Path) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    df[COLUMNS].to_csv(tmp, index=False, compression="gzip", float_format="%.6g")
    tmp.replace(path)


def load(path: Path) -> pd.DataFrame:
    path = Path(path)
    if not path.exists():
        return empty()
    df = pd.read_csv(
        path,
        dtype={"sensor": str, "family": str, "conf_raw": str},
        keep_default_na=False,
        na_values={"frp": [""], "lat": [""], "lon": [""], "scan": [""], "track": [""]},
    )
    for col in ("scan", "track"):  # stores written before v1.1 have no pixel size
        if col not in df:
            df[col] = df["family"].map(_DEFAULT_PIXEL_KM)
    return df[COLUMNS].astype(_DTYPES)
