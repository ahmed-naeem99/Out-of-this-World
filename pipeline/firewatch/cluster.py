"""Spatio-temporal clustering of detections into fire events.

Two detections are linked when they fall inside the pair's distance AND time window
(sensors.pair_threshold). An event is a connected component of links. This replaces
the 0.01-degree grid (which split fires at cell edges and at UTC midnight) and the
O(n*m) geodesic loop that took hours (AUDIT P1).

Positions are converted to Earth-centred 3-D coordinates (km), where straight-line
(chord) distance equals great-circle distance to within 1 m at the <= 5 km scale we link at.
"""

from __future__ import annotations

from itertools import combinations_with_replacement

import numpy as np
import pandas as pd
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

from .sensors import CONTINUITY_LINK, SCORED_FAMILIES, pair_threshold

EARTH_RADIUS_KM = 6371.0088


def to_xyz_km(lat: np.ndarray, lon: np.ndarray) -> np.ndarray:
    la, lo = np.radians(lat), np.radians(lon)
    return EARTH_RADIUS_KM * np.column_stack(
        [np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)]
    )


def _pairs(xyz_a, t_a, xyz_b, t_b, same: bool, km: float, minutes: float) -> np.ndarray:
    """Index pairs (into a, b) within km and minutes. Time is scaled so the window is a
    4-D box of half-side km; a Chebyshev query does the coarse filter, then exact checks."""
    scale = km / minutes
    tree_a = cKDTree(np.column_stack([xyz_a, t_a * scale]))
    if same:
        pairs = tree_a.query_pairs(km, p=np.inf, output_type="ndarray")
        i, j = pairs[:, 0], pairs[:, 1]
    else:
        tree_b = cKDTree(np.column_stack([xyz_b, t_b * scale]))
        coo = tree_a.sparse_distance_matrix(tree_b, km, p=np.inf, output_type="coo_matrix")
        i, j = coo.row, coo.col
    if len(i) == 0:
        return np.empty((0, 2), dtype=np.int64)
    d2 = ((xyz_a[i] - xyz_b[j]) ** 2).sum(axis=1)
    keep = d2 <= km * km
    return np.column_stack([i[keep], j[keep]])


def cluster(df: pd.DataFrame, continuity: bool = True) -> np.ndarray:
    """Return a dense cluster label per row; -1 for rows from unscored families (GOES).

    continuity=False gives the validated scoring units (no multi-day link)."""
    n = len(df)
    labels = np.full(n, -1, dtype=np.int64)
    if n == 0:
        return labels
    lat = df["lat"].to_numpy(float)
    lon = df["lon"].to_numpy(float)
    xyz = to_xyz_km(lat, lon)
    tmin = (df["t"].to_numpy(np.int64) - int(df["t"].min())) / 60.0
    fam = df["family"].to_numpy()

    idx = {f: np.flatnonzero(fam == f) for f in SCORED_FAMILIES}
    pts = {f: (xyz[ix], tmin[ix]) for f, ix in idx.items()}
    rows, cols = [], []
    for a, b in combinations_with_replacement(SCORED_FAMILIES, 2):
        if len(idx[a]) == 0 or len(idx[b]) == 0:
            continue
        km, minutes = pair_threshold(a, b)
        p = _pairs(*pts[a], *pts[b], a == b, km, minutes)
        if len(p):
            rows.append(idx[a][p[:, 0]])
            cols.append(idx[b][p[:, 1]])

    if continuity and len(idx["viirs"]) > 1:
        km, minutes = CONTINUITY_LINK
        p = _pairs(*pts["viirs"], *pts["viirs"], True, km, minutes)
        if len(p):
            rows.append(idx["viirs"][p[:, 0]])
            cols.append(idx["viirs"][p[:, 1]])

    scored = np.flatnonzero(np.isin(fam, SCORED_FAMILIES))
    if len(scored) == 0:
        return labels
    r = np.concatenate(rows) if rows else np.empty(0, dtype=np.int64)
    c = np.concatenate(cols) if cols else np.empty(0, dtype=np.int64)
    graph = coo_matrix((np.ones(len(r), dtype=np.int8), (r, c)), shape=(n, n))
    _, comp = connected_components(graph, directed=False)
    # densify over scored rows only, in order of first appearance
    _, dense = np.unique(comp[scored], return_inverse=True)
    labels[scored] = dense
    return labels
