"""Read FIRMS yearly country archive CSVs (large) with only the columns we need."""

from __future__ import annotations

from collections.abc import Iterable

import pandas as pd

from .detections import to_epoch_seconds
from .static_mask import StaticMask, build_mask


def read_archive(
    path: str, months: Iterable[int] | None = None, bbox: tuple | None = None
) -> pd.DataFrame:
    df = pd.read_csv(
        path,
        usecols=["latitude", "longitude", "acq_date", "type"],
        dtype={"type": "Int8"},
        engine="c",
    )
    when = pd.to_datetime(df["acq_date"], format="%Y-%m-%d", utc=True)
    out = pd.DataFrame(
        {
            "lat": df["latitude"],
            "lon": df["longitude"],
            "t": to_epoch_seconds(when),
            "type": df["type"],
        }
    )
    if bbox is not None:
        w, s_, e, n = bbox
        keep = out.lat.between(s_, n) & out.lon.between(w, e)
        out, when = out[keep], when[keep]
    if months is not None:
        out = out[when.dt.month.isin(list(months)).to_numpy()]
    return out.reset_index(drop=True)


def build_mask_from_archives(
    paths: Iterable[str], min_years: int, min_months: int, dilate: int, bbox: tuple | None = None
) -> StaticMask:
    paths = sorted(paths)
    frames = [read_archive(p, bbox=bbox)[["lat", "lon", "t"]] for p in paths]
    history = pd.concat(frames, ignore_index=True)
    years = sorted(pd.to_datetime(history["t"], unit="s").dt.year.unique().tolist())
    meta = {
        "source": "NASA FIRMS VIIRS S-NPP standard-processing yearly country archives",
        "files": [p.rsplit("/", 1)[-1] for p in paths],
        "years": f"{years[0]}-{years[-1]}",
        "rule": (
            f">= {min_months} distinct months over >= {min_years} distinct years, "
            f"dilated {dilate} cell(s)"
        ),
        "uses_firms_type_flag": False,
    }
    return build_mask(history, min_years=min_years, min_months=min_months, dilate=dilate, meta=meta)
