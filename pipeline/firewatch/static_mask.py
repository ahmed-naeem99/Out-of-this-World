"""Persistent heat-source mask (gas flares, plants, mines, refineries).

A 0.02-degree cell is persistent when it has satellite detections in at least
`min_months` distinct calendar months spread over at least `min_years` distinct years.
A single long fire season (one year) or a fire that overwinters (two years) does not
qualify; an industrial source that shows up year after year does. This replaces the
hand-written veto list (AUDIT C4): matching events get a penalty and a visible flag.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

CELL_DEG = 0.02


def cell_index(lat: np.ndarray, lon: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    # small epsilon so values printed as exact multiples (55.02) land in their own cell
    i = np.floor(np.asarray(lat, float) / CELL_DEG + 1e-9).astype(np.int64)
    j = np.floor(np.asarray(lon, float) / CELL_DEG + 1e-9).astype(np.int64)
    return i, j


class StaticMask:
    def __init__(self, cells: set[tuple[int, int]], meta: dict | None = None):
        self.cells = set(cells)
        self.meta = meta or {}
        self._keys = np.array(sorted(self._key(i, j) for i, j in self.cells), dtype=np.int64)

    @staticmethod
    def _key(i, j):
        return (np.asarray(i, np.int64) << 32) + (np.asarray(j, np.int64) & 0xFFFFFFFF)

    @classmethod
    def empty(cls) -> StaticMask:
        return cls(set())

    def __len__(self) -> int:
        return len(self.cells)

    def contains(self, lat: np.ndarray, lon: np.ndarray) -> np.ndarray:
        if len(self._keys) == 0:
            return np.zeros(len(np.atleast_1d(lat)), dtype=bool)
        i, j = cell_index(np.atleast_1d(lat), np.atleast_1d(lon))
        return np.isin(self._key(i, j), self._keys)

    def to_json(self) -> dict:
        cells = sorted(self.cells)
        return {
            "cell_deg": CELL_DEG,
            "meta": self.meta,
            "i": [c[0] for c in cells],
            "j": [c[1] for c in cells],
        }

    @classmethod
    def from_json(cls, data: dict) -> StaticMask:
        if data.get("cell_deg", CELL_DEG) != CELL_DEG:
            raise ValueError("mask built with a different cell size")
        return cls(set(zip(data["i"], data["j"], strict=True)), data.get("meta"))


def build_mask(
    history: pd.DataFrame,
    min_years: int = 3,
    min_months: int = 4,
    dilate: int = 0,
    meta: dict | None = None,
) -> StaticMask:
    """history: columns lat, lon, t (epoch seconds)."""
    if history.empty:
        return StaticMask(set(), meta)
    i, j = cell_index(history["lat"].to_numpy(), history["lon"].to_numpy())
    when = pd.to_datetime(history["t"].to_numpy(), unit="s", utc=True)
    cells = pd.DataFrame({"i": i, "j": j, "y": when.year, "ym": when.year * 12 + when.month})
    stats = (
        cells.drop_duplicates(["i", "j", "ym"])
        .groupby(["i", "j"])
        .agg(months=("ym", "size"), years=("y", "nunique"))
    )
    hot = stats[(stats.months >= min_months) & (stats.years >= min_years)].index
    out = {(int(a), int(b)) for a, b in hot}
    if dilate:
        grown = set()
        for a, b in out:
            for da in range(-dilate, dilate + 1):
                for db in range(-dilate, dilate + 1):
                    grown.add((a + da, b + db))
        out = grown
    return StaticMask(out, meta)
