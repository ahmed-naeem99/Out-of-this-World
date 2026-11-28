"""
Cut the historic replay weeks out of the FIRMS yearly archives (data/replays/<id>/).

Run from the repo root after downloading the archives (analysis/README.md):
    pipeline/.venv/bin/python analysis/build_replays.py
Writes trimmed per-sensor CSVs, matching National Fire Database records (nfdb.csv)
and an hourly wind field for the replay's peak hour (wind.json).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))
from firewatch.wind import fetch_wind_grid, grid_points  # noqa: E402

RAW = ROOT / "analysis" / "data" / "raw"
OUT = ROOT / "data" / "replays"
KEEP = ["latitude", "longitude", "acq_date", "acq_time", "confidence", "frp", "scan", "track"]

REPLAYS = [
    {
        "id": "fort-mcmurray-2016",
        "title": "Fort McMurray, May 2016",
        "summary": "The Horse River fire forced the evacuation of 88,000 people from Fort McMurray, Alberta, on May 3, 2016.",
        "window_end": "2016-05-07T23:59:59Z",
        "days": 8,
        "bbox": [-120.0, 52.0, -105.0, 60.0],
        "peak": "2016-05-03T22:00",
        "sources": {"VIIRS_SNPP_NRT": "viirs-snpp_2016_Canada.csv", "MODIS_NRT": "modis_2016_Canada.csv"},
    },
    {
        "id": "nwt-2023",
        "title": "Northwest Territories, August 2023",
        "summary": "Fires near Yellowknife, Hay River and Behchokǫ̀ led to the evacuation of about 70% of the territory's population.",
        "window_end": "2023-08-17T23:59:59Z",
        "days": 8,
        "bbox": [-118.5, 60.0, -112.0, 63.2],
        "peak": "2023-08-16T22:00",
        "sources": {
            "VIIRS_SNPP_NRT": "viirs-snpp_2023_Canada.csv",
            "VIIRS_NOAA20_NRT": "viirs-jpss1_2023_Canada.csv",
            "MODIS_NRT": "modis_2023_Canada.csv",
        },
    },
]


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    nfdb = pd.read_csv(RAW / "NFDB_point_20240613.txt", encoding="ISO-8859-1", low_memory=False)
    nfdb["REP_DATE"] = pd.to_datetime(nfdb["REP_DATE"], errors="coerce", utc=True)
    index = []
    for r in REPLAYS:
        d = OUT / r["id"]
        d.mkdir(exist_ok=True)
        end = pd.Timestamp(r["window_end"])
        start = end - pd.Timedelta(days=r["days"])
        w, s, e, n = r["bbox"]
        for sensor, fname in r["sources"].items():
            a = pd.read_csv(RAW / "firms_country" / fname, usecols=KEEP, dtype=str)
            date = pd.to_datetime(a["acq_date"], utc=True)
            lat, lon = a["latitude"].astype(float), a["longitude"].astype(float)
            keep = (date >= start.floor("D")) & (date <= end) & lat.between(s, n) & lon.between(w, e)
            a[keep].to_csv(d / f"{sensor}.csv.gz", index=False, compression="gzip")
            print(f"{r['id']}: {sensor} {int(keep.sum()):,} rows")
        rec = nfdb[
            nfdb.LATITUDE.between(s, n)
            & nfdb.LONGITUDE.between(w, e)
            & (nfdb.REP_DATE >= start - pd.Timedelta(days=60))
            & (nfdb.REP_DATE <= end + pd.Timedelta(days=2))
        ]
        pd.DataFrame(
            {
                "fire_id": rec.FIRE_ID.astype(str).str.strip(),
                "name": rec.FIRENAME.fillna("").astype(str).str.strip(),
                "agency": rec.SRC_AGENCY,
                "lat": rec.LATITUDE.round(4),
                "lon": rec.LONGITUDE.round(4),
                "start": rec.REP_DATE.dt.strftime("%Y-%m-%d"),
                "size_ha": rec.SIZE_HA.round(1),
                "cause": rec.CAUSE.fillna(""),
            }
        ).to_csv(d / "nfdb.csv", index=False)
        print(f"{r['id']}: {len(rec)} NFDB records")
        lats, lons = grid_points(step=2, box=(int(w), int(s), int(e), int(n)))
        (d / "wind.json").write_text(json.dumps(fetch_wind_grid(lats, lons, when=r["peak"]), separators=(",", ":")))
        index.append({k: r[k] for k in ("id", "title", "summary", "window_end", "days", "bbox")})
    (OUT / "index.json").write_text(json.dumps(index, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
