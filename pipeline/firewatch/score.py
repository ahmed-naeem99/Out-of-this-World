"""Explainable confidence score for a fire event.

    base    = sum over families present of  w_f * best_confidence_f
    extra   = sum over families of 0.2 * w_f * best_f * (n_f - 1)        capped at 0.20
    bonus   = 0.15 if >= 2 families agree; 0.15 if >= 3 distinct VIIRS overpasses
    score   = min(100, 100 * (base + extra + bonus) * penalty)
    penalty = PENALTY if the event sits on a persistent heat source, else 1

Every term is returned in the breakdown so the UI can show where the number came from.
"""

from __future__ import annotations

import pandas as pd

from .sensors import SCORED_FAMILIES

# Validated 2026-11-28 (analysis/retune_weights.py, docs/VALIDATION.md). A lone
# uncorroborated VIIRS pass scores as Potential (42-60); corroboration lifts it to Active.
# The 0.90/0.10/0.10 set deployed before let ~99% of known industrial sources through.
WEIGHTS = {"viirs": 0.60, "modis": 0.20, "landsat": 0.05}
MODIS_PRIMARY_WEIGHTS = {"modis": 0.70, "landsat": 0.10, "viirs": 0.0}

EXTRA_SCALE = 0.20
EXTRA_CAP = 0.20
MULTI_SENSOR_BONUS = 0.15
TRIPLE_PASS_BONUS = 0.15
PENALTY = 0.40

TIER_CONFIRMED, TIER_ACTIVE, TIER_POTENTIAL, TIER_FILTERED = 3, 2, 1, 0
TIER_NAMES = {3: "Confirmed Fire", 2: "Active Alert", 1: "Potential Anomaly", 0: "Below threshold"}


def tier(score: float) -> int:
    if score >= 85:
        return TIER_CONFIRMED
    if score >= 60:
        return TIER_ACTIVE
    if score >= 40:
        return TIER_POTENTIAL
    return TIER_FILTERED


def score_event(
    det: pd.DataFrame, persistent: bool, weights: dict | None = None
) -> tuple[float, dict]:
    weights = dict(weights or WEIGHTS)
    det = det[det["family"].isin(SCORED_FAMILIES)]
    present = [f for f in SCORED_FAMILIES if (det["family"] == f).any()]
    weight_set = "standard"
    if "viirs" not in present:
        weights, weight_set = dict(MODIS_PRIMARY_WEIGHTS), "modis_primary"

    contributions, extra = [], 0.0
    for f in present:
        rows = det[det["family"] == f]
        best = float(rows["conf"].max())
        w = float(weights.get(f, 0.0))
        contributions.append(
            {"family": f, "weight": w, "confidence": best, "points": 100 * w * best}
        )
        extra += EXTRA_SCALE * w * best * (len(rows) - 1)

    bonuses = []
    extra = min(extra, EXTRA_CAP)
    if extra > 0:
        bonuses.append({"kind": "extra_detections", "points": 100 * extra})
    if len(present) >= 2:
        bonuses.append({"kind": "multi_sensor", "points": 100 * MULTI_SENSOR_BONUS})
    viirs = det[det["family"] == "viirs"]
    overpasses = len(viirs[["sensor", "t"]].drop_duplicates())
    if overpasses >= 3:
        bonuses.append({"kind": "triple_pass", "points": 100 * TRIPLE_PASS_BONUS})

    penalty = PENALTY if persistent else 1.0
    raw = sum(c["points"] for c in contributions) + sum(b["points"] for b in bonuses)
    score = min(100.0, raw * penalty)
    return score, {
        "contributions": contributions,
        "bonuses": bonuses,
        "penalty": penalty,
        "persistent_heat_source": bool(persistent),
        "weight_set": weight_set,
        "viirs_overpasses": int(overpasses),
        "n_scored": int(len(det)),
    }
