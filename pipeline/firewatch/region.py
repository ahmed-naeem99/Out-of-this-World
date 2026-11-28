"""Coverage area: keep only detections inside Canada (Natural Earth 1:50m outline)."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd


def _ring_contains(ring: np.ndarray, x: np.ndarray, y: np.ndarray) -> np.ndarray:
    """Vectorised even-odd ray casting for one ring (N x 2 array of lon, lat)."""
    inside = np.zeros(len(x), dtype=bool)
    xi, yi = ring[:-1, 0], ring[:-1, 1]
    xj, yj = ring[1:, 0], ring[1:, 1]
    for a, b, c, d in zip(xi, yi, xj, yj, strict=True):
        crosses = (b > y) != (d > y)
        if not crosses.any():
            continue
        xs = a + (y - b) * (c - a) / (d - b + 1e-15)
        inside ^= crosses & (x < xs)
    return inside


class Region:
    def __init__(self, polygons: list[list[np.ndarray]], name: str = "region"):
        self.name = name
        self.polygons = polygons  # each polygon: [outer ring, *holes]
        self.boxes = [
            (p[0][:, 0].min(), p[0][:, 1].min(), p[0][:, 0].max(), p[0][:, 1].max())
            for p in polygons
        ]

    @classmethod
    def from_geojson(cls, path: Path) -> Region:
        f = json.loads(Path(path).read_text())
        geom = f["geometry"] if "geometry" in f else f
        coords = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        polys = [[np.asarray(r, dtype=float) for r in poly] for poly in coords]
        return cls(polys, f.get("properties", {}).get("name", "region"))

    def contains(self, lat, lon) -> np.ndarray:
        y, x = np.asarray(lat, float), np.asarray(lon, float)
        out = np.zeros(len(x), dtype=bool)
        for poly, (w, s, e, n) in zip(self.polygons, self.boxes, strict=True):
            cand = ~out & (x >= w) & (x <= e) & (y >= s) & (y <= n)
            if not cand.any():
                continue
            idx = np.flatnonzero(cand)
            hit = _ring_contains(poly[0], x[idx], y[idx])
            for hole in poly[1:]:
                hit &= ~_ring_contains(hole, x[idx], y[idx])
            out[idx[hit]] = True
        return out

    def filter(self, df: pd.DataFrame) -> pd.DataFrame:
        if df.empty:
            return df
        return df[self.contains(df["lat"].to_numpy(), df["lon"].to_numpy())].reset_index(drop=True)
