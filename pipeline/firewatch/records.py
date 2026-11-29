"""Match a satellite fire event to an officially reported fire (agency record)."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from .cluster import to_xyz_km
from .detections import to_epoch_seconds

WINDOW_BEFORE_DAYS = 45  # an event can be weeks into a reported fire
WINDOW_AFTER_DAYS = 2
CAUSES = {
    "H": "Human",
    "N": "Lightning",
    "L": "Lightning",
    "U": "Undetermined",
}  # satellites often see a fire before it is reported


class Records:
    """Columns: fire_id, name, agency, lat, lon, start (YYYY-MM-DD), size_ha, cause."""

    def __init__(self, df: pd.DataFrame):
        self.df = df.reset_index(drop=True)
        self.start = to_epoch_seconds(pd.to_datetime(self.df["start"], utc=True)) if len(df) else []
        self.xyz = (
            to_xyz_km(self.df["lat"].to_numpy(float), self.df["lon"].to_numpy(float))
            if len(df)
            else None
        )

    @classmethod
    def from_csv(cls, path: Path) -> Records:
        return cls(pd.read_csv(path, keep_default_na=False, dtype={"fire_id": str, "name": str}))

    @classmethod
    def empty(cls) -> Records:
        return cls(
            pd.DataFrame(
                columns=["fire_id", "name", "agency", "lat", "lon", "start", "size_ha", "cause"]
            )
        )

    def match(self, lat: float, lon: float, t: int) -> dict | None:
        if not len(self.df):
            return None
        start = np.asarray(self.start, dtype=np.int64)
        ok_time = (start <= t + WINDOW_AFTER_DAYS * 86400) & (
            t - start <= WINDOW_BEFORE_DAYS * 86400
        )
        if not ok_time.any():
            return None
        d = np.linalg.norm(self.xyz - to_xyz_km(np.array([lat]), np.array([lon]))[0], axis=1)
        size = self.df["size_ha"].to_numpy(float)
        reach = np.minimum(10 + np.sqrt(np.maximum(size, 0) / 100 / np.pi), 60)  # km
        ok = ok_time & (d <= reach)
        if not ok.any():
            return None
        i = int(np.flatnonzero(ok)[np.argmin(d[ok])])
        r = self.df.iloc[i]
        return {
            "fire_id": str(r["fire_id"]),
            "name": str(r["name"]) or None,
            "agency": str(r["agency"]),
            "start": str(r["start"])[:10],
            "size_ha": float(r["size_ha"]),
            "cause": CAUSES.get(str(r["cause"])),
            "km": round(float(d[i]), 1),
        }
