"""Season history: one summary per fire for the whole year (docs/M4_DESIGN.md).

Live event ids come from a fire's first detection, so they change when that detection
leaves the 8-day window. A season fire therefore follows its live event by id, and
otherwise by place and time (boxes within LINK_KM, gap at most LINK_GAP_S), mirroring
the 1.5 km / 36 h continuity rule used for live events.
"""

from __future__ import annotations

import math
from datetime import UTC, datetime
from pathlib import Path

SCHEMA_PATH = Path(__file__).parent / "schema" / "season.schema.json"
LINK_KM = 2.0
LINK_GAP_S = 36 * 3600
KM_PER_DEG = 111.32


def _year(ts: int) -> int:
    return datetime.fromtimestamp(ts, UTC).year


def _iso(ts: int) -> str:
    return datetime.fromtimestamp(int(ts), UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _bbox(points: list, lat: float, lon: float) -> list[float]:
    if not points:
        return [lon, lat, lon, lat]
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    return [min(xs), min(ys), max(xs), max(ys)]


def _gap_km(a: list[float], b: list[float]) -> float:
    """Shortest distance between two lon/lat boxes, in km (0 when they overlap)."""
    lat = math.radians((a[1] + a[3] + b[1] + b[3]) / 4)
    dx = max(0.0, max(a[0], b[0]) - min(a[2], b[2])) * KM_PER_DEG * math.cos(lat)
    dy = max(0.0, max(a[1], b[1]) - min(a[3], b[3])) * KM_PER_DEG
    return math.hypot(dx, dy)


def _events(payload: dict) -> list[dict]:
    e, t0 = payload["events"], int(payload["t0"])
    out = []
    for i, eid in enumerate(e["id"]):
        if int(e["tier"][i]) < 1:
            continue  # below Potential: not shown on the map, not kept for the season
        b = payload.get("breakdown", {}).get(eid, {}) or {}
        shape = b.get("shape") or {}
        series = shape.get("series") or []
        lat, lon = float(e["lat"][i]), float(e["lon"][i])
        out.append(
            {
                "live": eid,
                "lat": lat,
                "lon": lon,
                "first_seen": t0 + int(e["first_seen"][i]) * 60,
                "last_seen": t0 + int(e["t"][i]) * 60,
                "tier": int(e["tier"][i]),
                "score": float(e["score"][i]),
                "n_det": int(e["n_det"][i]),
                "frp": float(e["frp"][i]) if e["frp"][i] is not None else None,
                "area_ha": float(series[-1][3]) if series else 0.0,
                "place": e["place"][i],
                "bbox": _bbox(shape.get("hull") or [], lat, lon),
                "record": b.get("record"),
            }
        )
    return out


def _match(fires: dict, ev: dict) -> str | None:
    for sid, f in fires.items():
        if f.get("live") == ev["live"]:
            return sid
    best, best_km = None, LINK_KM
    for sid, f in fires.items():
        if ev["first_seen"] - f["last_seen"] > LINK_GAP_S:
            continue
        km = _gap_km(f["bbox"], ev["bbox"])
        if km <= best_km:
            best, best_km = sid, km
    return best


def _hi(a, b):
    return b if a is None else a if b is None else max(a, b)


def update_season(season: dict | None, payload: dict, now: int) -> tuple[dict, dict | None]:
    """Fold this run's visible events into the season. Returns (season, finished season or None)."""
    year, archived = _year(now), None
    if season is None:
        # the first season starts with the 8 days already on the map
        start = max(int(payload.get("t0", now)), int(datetime(year, 1, 1, tzinfo=UTC).timestamp()))
        season = {"year": year, "since": start, "fires": {}}
    elif season["year"] != year:
        jan1 = int(datetime(year, 1, 1, tzinfo=UTC).timestamp())
        archived, season = season, {"year": year, "since": jan1, "fires": {}}
    fires = season["fires"]
    for ev in _events(payload):
        if _year(ev["last_seen"]) != year:
            continue  # last year's tail (the 8-day window spans New Year)
        sid = _match(fires, ev)
        if sid is None:
            fires[ev["live"]] = {k: v for k, v in ev.items()}
            continue
        f = fires[sid]
        f["first_seen"] = min(f["first_seen"], ev["first_seen"])
        if ev["last_seen"] >= f["last_seen"]:
            f["last_seen"], f["lat"], f["lon"], f["place"] = (
                ev["last_seen"],
                ev["lat"],
                ev["lon"],
                ev["place"] or f["place"],
            )
        f["tier"] = max(f["tier"], ev["tier"])
        f["score"] = max(f["score"], ev["score"])
        f["n_det"] = max(f["n_det"], ev["n_det"])
        f["frp"] = _hi(f["frp"], ev["frp"])
        f["area_ha"] = max(f["area_ha"], ev["area_ha"])
        f["bbox"] = [
            min(f["bbox"][0], ev["bbox"][0]),
            min(f["bbox"][1], ev["bbox"][1]),
            max(f["bbox"][2], ev["bbox"][2]),
            max(f["bbox"][3], ev["bbox"][3]),
        ]
        f["record"] = f.get("record") or ev["record"]
        f["live"] = ev["live"]
    return season, archived


def _province(place: str | None) -> str | None:
    if place and ", " in place:
        return place.rsplit(", ", 1)[1]
    return None


def season_payload(season: dict, tracked_since: int | None = None, live_ids=None) -> dict:
    """Compact columns for the web, largest fires first. `live` is kept only for fires
    still in the current live window, so the site can link to their full details."""
    fires = sorted(season["fires"].items(), key=lambda kv: (-kv[1]["area_ha"], kv[0]))
    live_ids = set(live_ids) if live_ids is not None else None
    cols = {
        k: []
        for k in (
            "id",
            "lat",
            "lon",
            "first_seen",
            "last_seen",
            "tier",
            "score",
            "n_det",
            "frp",
            "area_ha",
            "place",
            "prov",
            "live",
            "record",
        )
    }
    for sid, f in fires:
        cols["id"].append(sid)
        cols["lat"].append(round(f["lat"], 4))
        cols["lon"].append(round(f["lon"], 4))
        cols["first_seen"].append(int(f["first_seen"]))
        cols["last_seen"].append(int(f["last_seen"]))
        cols["tier"].append(int(f["tier"]))
        cols["score"].append(round(float(f["score"]), 1))
        cols["n_det"].append(int(f["n_det"]))
        cols["frp"].append(None if f["frp"] is None else round(float(f["frp"]), 1))
        cols["area_ha"].append(round(float(f["area_ha"])))
        cols["place"].append(f["place"])
        cols["prov"].append(_province(f["place"]))
        live = f.get("live")
        cols["live"].append(live if live_ids is None or live in live_ids else None)
        rec = f.get("record")
        cols["record"].append(
            {k: rec.get(k) for k in ("fire_id", "name", "agency", "size_ha")} if rec else None
        )
    since = tracked_since if tracked_since is not None else season.get("since")
    return {
        "version": 1,
        "year": season["year"],
        "tracked_since": _iso(since) if since else None,
        "fires": cols,
    }


def run_season(store_dir: Path, out_dir: Path, payload: dict, now: int) -> dict:
    """Update data-store/season.json and publish data/season/<year>.json plus index.json.
    Finished seasons stay beside the store as season-<year>.json and are republished."""
    import json

    store_dir, out = Path(store_dir), Path(out_dir) / "season"
    path = store_dir / "season.json"
    season = json.loads(path.read_text()) if path.exists() else None
    season, archived = update_season(season, payload, now)
    store_dir.mkdir(parents=True, exist_ok=True)
    if archived:
        (store_dir / f"season-{archived['year']}.json").write_text(
            json.dumps(archived, separators=(",", ":"))
        )
    path.write_text(json.dumps(season, separators=(",", ":")))
    out.mkdir(parents=True, exist_ok=True)
    live_ids = payload["events"]["id"]
    years = []
    for f in [path, *sorted(store_dir.glob("season-*.json"))]:
        s = json.loads(f.read_text())
        ids = live_ids if f == path else []
        (out / f"{s['year']}.json").write_text(
            json.dumps(season_payload(s, live_ids=ids), separators=(",", ":"))
        )
        years.append({"year": s["year"], "fires": len(s["fires"])})
    years.sort(key=lambda y: -y["year"])
    (out / "index.json").write_text(json.dumps(years, separators=(",", ":")))
    return season
