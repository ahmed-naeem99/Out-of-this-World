"""Human-readable locations: "11 km NW of Fort Chipewyan, AB"."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
from scipy.spatial import cKDTree

from .cluster import to_xyz_km

MAX_KM = 150.0
NEAR_KM = 2.0
_POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]


def bearing_label(deg: float) -> str:
    return _POINTS[int(((deg % 360) + 22.5) // 45) % 8]


def _bearing(lat1, lon1, lat2, lon2) -> float:
    p1, p2 = np.radians(lat1), np.radians(lat2)
    dl = np.radians(lon2 - lon1)
    x = np.sin(dl) * np.cos(p2)
    y = np.cos(p1) * np.sin(p2) - np.sin(p1) * np.cos(p2) * np.cos(dl)
    return float(np.degrees(np.arctan2(x, y)) % 360)


class Places:
    def __init__(self, df: pd.DataFrame):
        self.df = df.reset_index(drop=True)
        self.tree = cKDTree(to_xyz_km(self.df["lat"].to_numpy(), self.df["lon"].to_numpy()))

    @classmethod
    def from_csv(cls, path: Path) -> Places:
        return cls(pd.read_csv(path, keep_default_na=False))

    def describe_many(self, lats, lons) -> list[str | None]:
        lats, lons = np.asarray(lats, float), np.asarray(lons, float)
        if len(lats) == 0:
            return []
        dist, idx = self.tree.query(to_xyz_km(lats, lons), k=1)
        out = []
        for lat, lon, d, i in zip(lats, lons, dist, idx, strict=True):
            if d > MAX_KM:
                out.append(None)
                continue
            row = self.df.iloc[int(i)]
            name = f"{row['name']}, {row['admin']}"
            if d < NEAR_KM:
                out.append(f"near {name}")
            else:
                direction = bearing_label(_bearing(row["lat"], row["lon"], lat, lon))
                out.append(f"{round(d):.0f} km {direction} of {name}")
        return out

    def describe(self, lat: float, lon: float) -> str | None:
        return self.describe_many([lat], [lon])[0]
