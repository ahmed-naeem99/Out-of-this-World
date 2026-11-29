"""Compact, columnar JSON for the web app (contract: schema/payload.schema.json)."""

from __future__ import annotations

import json
import math
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import pandas as pd

from .events import build_events
from .geometry import describe_event
from .places import Places
from .records import Records
from .sensors import SENSOR_IDS
from .static_mask import StaticMask

SCHEMA_PATH = Path(__file__).parent / "schema" / "payload.schema.json"
FAMILIES = ["viirs", "modis", "landsat", "goes"]


def iso(ts: int) -> str:
    return datetime.fromtimestamp(int(ts), UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _num(v, digits=1):
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return None
    return round(float(v), digits)


def build_payload(
    df: pd.DataFrame,
    mask: StaticMask,
    now: int,
    mode: str,
    days: float,
    weights: dict | None = None,
    places: Places | None = None,
    records: Records | None = None,
) -> dict:
    df = df.sort_values(["t", "sensor", "lat", "lon"]).reset_index(drop=True)
    t0 = int(now - days * 86400)
    events = build_events(df, mask, weights)
    events.sort(key=lambda e: (-e["tier"], -e["score"], -e["t"]))

    conf = df["conf"].to_numpy() if len(df) else np.array([])
    raw = {
        "lat": [round(float(v), 4) for v in df["lat"]],
        "lon": [round(float(v), 4) for v in df["lon"]],
        "t": [int((v - t0) // 60) for v in df["t"]],
        "s": [SENSOR_IDS.index(s) for s in df["sensor"]],
        "c": [3 if c >= 1.0 else 2 if c >= 0.7 else 1 for c in conf],
        "frp": [_num(v) for v in df["frp"]],
        # pixel footprint (km): the satellite pixel's real-world size, for true-size drawing
        "px": [
            round(float(np.sqrt(a * b)), 2) for a, b in zip(df["scan"], df["track"], strict=True)
        ],
        # 1 = inside the persistent heat-source mask (flare, plant, mine)
        "m": [int(v) for v in mask.contains(df["lat"].to_numpy(), df["lon"].to_numpy())]
        if len(df)
        else [],
    }
    ev = {
        k: []
        for k in (
            "id",
            "lat",
            "lon",
            "t",
            "first_seen",
            "score",
            "tier",
            "n_det",
            "fam",
            "persistent",
            "frp",
            "place",
        )
    }
    breakdown = {}
    labels = (
        places.describe_many([e["lat"] for e in events], [e["lon"] for e in events])
        if places
        else []
    )
    for k, e in enumerate(events):
        ev["place"].append(labels[k] if places else None)
        ev["id"].append(e["id"])
        ev["lat"].append(e["lat"])
        ev["lon"].append(e["lon"])
        ev["t"].append(int((e["t"] - t0) // 60))
        ev["first_seen"].append(int((e["first_seen"] - t0) // 60))
        ev["score"].append(e["score"])
        ev["tier"].append(e["tier"])
        ev["n_det"].append(e["n_det"])
        ev["fam"].append(sum(1 << FAMILIES.index(f) for f in e["families"]))
        ev["persistent"].append(int(e["persistent"]))
        ev["frp"].append(_num(e["frp_max"]))
        b = e["breakdown"]
        breakdown[e["id"]] = {
            "contributions": [
                {
                    "family": c["family"],
                    "weight": c["weight"],
                    "confidence": c["confidence"],
                    "points": round(c["points"], 1),
                }
                for c in b["contributions"]
            ],
            "bonuses": [{"kind": x["kind"], "points": round(x["points"], 1)} for x in b["bonuses"]],
            "penalty": b["penalty"],
            "weight_set": b["weight_set"],
            "overpasses": b["viirs_overpasses"],
            "detections": e["det_index"],
        }
        shape = describe_event(df.iloc[e["det_index"]])
        shape["series"] = [[int((t - t0) // 60), n, f, a] for t, n, f, a in shape["series"]]
        entry = breakdown[e["id"]]
        entry["shape"] = shape
        entry["nearby"] = places.nearby(e["lat"], e["lon"], k=3) if places else []
        entry["record"] = records.match(e["lat"], e["lon"], e["first_seen"]) if records else None
    return {
        "version": 1,
        "mode": mode,
        "generated_at": iso(now),
        "t0": t0,
        "sensors": SENSOR_IDS,
        "families": FAMILIES,
        "events": ev,
        "breakdown": breakdown,
        "raw": raw,
    }


def write_json(path: Path, data: dict) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, separators=(",", ":"), allow_nan=False))
    tmp.replace(path)
