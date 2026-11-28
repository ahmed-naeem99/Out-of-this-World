import gzip
import json
import time
from pathlib import Path

import jsonschema
import pandas as pd
import pytest
import responses

from firewatch import pipeline
from firewatch.export import SCHEMA_PATH, build_payload
from firewatch.firms import FirmsClient, FirmsConfigError
from firewatch.static_mask import StaticMask
from tests.conftest import REPO, det, frame, ts

N20, N21, MODIS = "VIIRS_NOAA20_NRT", "VIIRS_NOAA21_NRT", "MODIS_NRT"
SCHEMA = json.loads(Path(SCHEMA_PATH).read_text())


def sample():
    return frame(
        det(N20, 55.0, -115.0, "2025-08-15 10:00", "h", 20),
        det(MODIS, 55.0, -115.0, "2025-08-15 10:30", "90", 30),
        det(N21, 60.0, -120.0, "2025-08-15 11:00", "l", 1),
        det("GOES_NRT", 50.0, -100.0, "2025-08-15 11:00", "71", 40),
    )


def test_payload_is_columnar_and_valid():
    now = ts("2025-08-15 12:00")
    payload = build_payload(sample(), StaticMask.empty(), now=now, mode="live", days=8)
    jsonschema.validate(payload, SCHEMA)
    ev, raw = payload["events"], payload["raw"]
    assert len(ev["id"]) == 2 and len(raw["lat"]) == 4
    assert all(len(v) == len(ev["id"]) for v in ev.values())
    assert all(len(v) == len(raw["lat"]) for k, v in raw.items())
    assert payload["sensors"] == [
        "VIIRS_NOAA20_NRT",
        "VIIRS_NOAA21_NRT",
        "VIIRS_SNPP_NRT",
        "MODIS_NRT",
        "LANDSAT_NRT",
        "GOES_NRT",
    ]
    assert set(payload["breakdown"]) == set(ev["id"])
    # detections of an event point back into the raw arrays
    first = payload["breakdown"][ev["id"][0]]
    assert all(0 <= i < len(raw["lat"]) for i in first["detections"])


def test_payload_times_are_compact_minutes_from_epoch_base():
    now = ts("2025-08-15 12:00")
    p = build_payload(sample(), StaticMask.empty(), now=now, mode="live", days=8)
    assert p["t0"] == now - 8 * 86400
    t = p["raw"]["t"][0]
    assert isinstance(t, int) and p["t0"] + t * 60 == ts("2025-08-15 10:00")


def test_payload_labels_events_with_nearest_place():
    from firewatch.places import Places

    places = Places(
        pd.DataFrame(
            {"name": ["Testville"], "admin": ["AB"], "lat": [55.0], "lon": [-115.0], "pop": [1]}
        )
    )
    p = build_payload(
        sample(), StaticMask.empty(), now=ts("2025-08-15 12:00"), mode="live", days=8, places=places
    )
    assert "near Testville, AB" in p["events"]["place"]
    assert None in p["events"]["place"]  # 60N,120W is > 150 km from Testville


def test_payload_handles_no_data():
    p = build_payload(frame(), StaticMask.empty(), now=ts("2025-08-15 12:00"), mode="live", days=8)
    jsonschema.validate(p, SCHEMA)
    assert p["events"]["id"] == [] and p["raw"]["lat"] == []


def _register_all(fixtures_dir, status_override=None):
    for sensor, days in [
        ("VIIRS_NOAA20_NRT", 2),
        ("VIIRS_NOAA21_NRT", 2),
        ("VIIRS_SNPP_NRT", 2),
        ("MODIS_NRT", 2),
        ("LANDSAT_NRT", 2),
        ("GOES_NRT", 1),
    ]:
        u = f"https://firms.modaps.eosdis.nasa.gov/api/area/csv/K/{sensor}/-141,41,-52,84/{days}"
        if status_override and sensor in status_override:
            responses.get(u, status=status_override[sensor])
        else:
            responses.get(u, body=(fixtures_dir / f"{sensor}.csv").read_text())


@responses.activate
def test_live_run_writes_files_and_meta(tmp_path, fixtures_dir):
    _register_all(fixtures_dir, status_override={"MODIS_NRT": 500})
    store = tmp_path / "store.csv.gz"
    out = tmp_path / "site"
    client = FirmsClient("K", retries=1, backoff=0, sleep=lambda s: None)
    meta = pipeline.run_live(client, store, out, StaticMask.empty(), now=ts("2026-11-28 12:00"))
    assert (out / "live" / "latest.json").exists() and (out / "live" / "meta.json").exists()
    on_disk = json.loads((out / "live" / "meta.json").read_text())
    assert on_disk == meta
    by = {s["id"]: s for s in meta["sensors"]}
    assert by["MODIS_NRT"]["status"] == "down"
    assert by["VIIRS_SNPP_NRT"]["status"] == "empty"
    assert by["VIIRS_NOAA20_NRT"]["status"] == "ok" and by["VIIRS_NOAA20_NRT"]["latest_detection"]
    assert meta["mode"] == "live" and meta["generated_at"] == "2026-11-28T12:00:00Z"
    assert store.exists()
    jsonschema.validate(json.loads((out / "live" / "latest.json").read_text()), SCHEMA)


@responses.activate
def test_live_run_keeps_previous_store_rows_when_a_sensor_is_down(tmp_path, fixtures_dir):
    from firewatch import detections as D

    store = tmp_path / "store.csv.gz"
    D.save(frame(det(MODIS, 55, -115, "2026-11-27 10:00", "90")), store)
    _register_all(fixtures_dir, status_override={"MODIS_NRT": 500})
    client = FirmsClient("K", retries=1, backoff=0, sleep=lambda s: None)
    pipeline.run_live(
        client, store, tmp_path / "site", StaticMask.empty(), now=ts("2026-11-28 12:00")
    )
    assert (D.load(store).sensor == MODIS).sum() == 1


@responses.activate
def test_live_run_fails_loudly_on_bad_key(tmp_path, fixtures_dir):
    responses.get(
        "https://firms.modaps.eosdis.nasa.gov/api/area/csv/K/VIIRS_NOAA20_NRT/-141,41,-52,84/2",
        body=(fixtures_dir / "invalid_key.txt").read_text(),
    )
    with pytest.raises(FirmsConfigError):
        pipeline.run_live(
            FirmsClient("K", sleep=lambda s: None),
            tmp_path / "s.csv.gz",
            tmp_path / "o",
            StaticMask.empty(),
            now=ts("2026-11-28 12:00"),
        )
    assert not (tmp_path / "o" / "live" / "latest.json").exists()


def test_replay_excludes_synthetic_rows_and_anchors_time(tmp_path):
    src = tmp_path / "csv"
    src.mkdir()
    (src / "viirs_noaa20.csv").write_text(
        "latitude,longitude,acq_date,acq_time,confidence,frp\n"
        "55.0,-115.0,2025-08-15,1430,h,10\n"
        "59.123,-111.456,2025-08-17,1430,h,10\n"  # one of the seeder's synthetic points
    )
    meta = pipeline.run_replay(src, tmp_path / "site", StaticMask.empty())
    data = json.loads((tmp_path / "site" / "replay" / "2025-08.json").read_text())
    assert len(data["raw"]["lat"]) == 1
    assert meta["mode"] == "replay" and meta["window"]["to"] == "2025-08-17T23:59:59Z"


@pytest.mark.slow
def test_replay_week_end_to_end_is_fast_and_small(tmp_path):
    src = REPO / "data" / "replay"
    if not src.exists():
        src = REPO / "demo_data"
    start = time.perf_counter()
    pipeline.run_replay(src, tmp_path, StaticMask.empty())
    elapsed = time.perf_counter() - start
    assert elapsed < 10, f"replay took {elapsed:.1f}s"
    body = (tmp_path / "replay" / "2025-08.json").read_bytes()
    assert len(gzip.compress(body)) < 2_000_000
    data = json.loads(body)
    assert len(data["raw"]["lat"]) > 60000
    # AUDIT C2: Saskatchewan fires appear
    lon = pd.Series(data["events"]["lon"])
    lat = pd.Series(data["events"]["lat"])
    tiers = pd.Series(data["events"]["tier"])
    assert ((lon > -110) & (lon < -101.4) & (lat > 49) & (lat < 60) & (tiers >= 1)).sum() > 50
