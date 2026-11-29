"""Turn clustered detections into scored fire events."""

from __future__ import annotations

import hashlib

import numpy as np
import pandas as pd

from .cluster import cluster
from .score import WEIGHTS, score_event, tier
from .static_mask import StaticMask

SCORING_WINDOW_S = 24 * 3600  # score on the latest day of evidence; history only sets first_seen
PERSISTENT_SHARE = 0.5  # event is persistent when more than half its scored detections are masked


def _event_id(first: pd.Series) -> str:
    key = f"{first.sensor}|{first.lat:.3f}|{first.lon:.3f}|{int(first.t)}"
    return hashlib.sha1(key.encode()).hexdigest()[:12]


def build_events(df: pd.DataFrame, mask: StaticMask, weights: dict | None = None) -> list[dict]:
    if df.empty:
        return []
    df = df.reset_index(drop=True)
    labels = cluster(df)  # fire identity: links the same fire across days
    units = cluster(df, continuity=False)  # scoring units, exactly as validated
    in_mask = mask.contains(df["lat"].to_numpy(), df["lon"].to_numpy())
    events = []
    order = np.argsort(labels, kind="stable")
    sorted_labels = labels[order]
    starts = np.flatnonzero(np.r_[True, sorted_labels[1:] != sorted_labels[:-1]])
    bounds = np.r_[starts, len(order)]
    for k in range(len(starts)):
        members = order[bounds[k] : bounds[k + 1]]
        if labels[members[0]] < 0:
            continue
        group = df.iloc[members]
        latest = int(group["t"].max())
        # score = best recent scoring unit, each scored on its own latest 24 h (as validated)
        best = None
        for unit in np.unique(units[members]):
            rows = members[units[members] == unit]
            unit_t = df["t"].to_numpy()[rows]
            if unit_t.max() < latest - SCORING_WINDOW_S:
                continue
            recent_rows = rows[unit_t > unit_t.max() - SCORING_WINDOW_S]
            persistent_u = bool(in_mask[recent_rows].mean() > PERSISTENT_SHARE)
            s_u, b_u = score_event(df.iloc[recent_rows], persistent_u, weights or WEIGHTS)
            if best is None or s_u > best[0]:
                best = (s_u, b_u, persistent_u, recent_rows)
        score, breakdown, persistent, recent_rows = best
        recent = df.iloc[recent_rows]
        score = round(score, 1)
        frp = recent["frp"].fillna(-1.0).to_numpy()
        anchor = (
            recent.iloc[int(np.argmax(frp))]
            if (frp > 0).any()
            else recent.loc[recent["t"].idxmax()]
        )
        first = group.sort_values(["t", "sensor", "lat", "lon"]).iloc[0]
        events.append(
            {
                "id": _event_id(first),
                "lat": round(float(anchor.lat), 5),
                "lon": round(float(anchor.lon), 5),
                "t": latest,
                "first_seen": int(first.t),
                "score": score,
                "tier": tier(score),
                "n_det": int(len(group)),
                "families": sorted(set(group["family"])),
                "persistent": persistent,
                "frp_max": float(np.nanmax(group["frp"])) if group["frp"].notna().any() else None,
                "breakdown": breakdown,
                "det_index": members.tolist(),
            }
        )
    return events
