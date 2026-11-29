"""Coarse wind field over Canada from Open-Meteo (free, no key) for the animated wind layer."""

from __future__ import annotations

import math

import requests

WIND_URL = "https://api.open-meteo.com/v1/forecast"
ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"


def grid_points(step: int = 4, box=(-140, 42, -52, 82)) -> tuple[list[float], list[float]]:
    w, s, e, n = box
    lats, lons = [], []
    for la in range(s, n + 1, step):
        for lo in range(w, e + 1, step):
            lats.append(la)
            lons.append(lo)
    return lats, lons


def _uv(speed: float, direction_from: float) -> tuple[float, float]:
    rad = math.radians(direction_from)
    return -speed * math.sin(rad), -speed * math.cos(rad)


def fetch_wind_grid(lats, lons, session=None, when: str | None = None) -> dict:
    """Current wind (or the hour `when`, ISO 'YYYY-MM-DDTHH:00', from the ERA5 archive)."""
    session = session or requests.Session()
    params = {
        "latitude": ",".join(map(str, lats)),
        "longitude": ",".join(map(str, lons)),
        "wind_speed_unit": "ms",
    }
    if when is None:
        params["current"] = "wind_speed_10m,wind_direction_10m"
        resp = session.get(WIND_URL, params=params, timeout=60)
    else:
        params.update(
            {
                "hourly": "wind_speed_10m,wind_direction_10m",
                "start_date": when[:10],
                "end_date": when[:10],
            }
        )
        resp = session.get(ARCHIVE_URL, params=params, timeout=120)
    resp.raise_for_status()
    data = resp.json()
    data = data if isinstance(data, list) else [data]
    u, v, stamp = [], [], None
    for d in data:
        if when is None:
            cur = d["current"]
            speed, direc, stamp = cur["wind_speed_10m"], cur["wind_direction_10m"], cur["time"]
        else:
            hours = d["hourly"]["time"]
            k = hours.index(when[:13] + ":00") if when[:13] + ":00" in hours else len(hours) // 2
            speed, direc, stamp = (
                d["hourly"]["wind_speed_10m"][k],
                d["hourly"]["wind_direction_10m"][k],
                hours[k],
            )
        a, b = _uv(speed or 0.0, direc or 0.0)
        u.append(round(a, 2))
        v.append(round(b, 2))
    return {"lat": list(lats), "lon": list(lons), "u": u, "v": v, "time": f"{stamp}Z"}
