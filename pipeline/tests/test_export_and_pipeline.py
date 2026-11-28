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
FAKE_WIND = lambda: {
    "lat": [50],
    "lon": [-100],
    "u": [1.0],
    "v": [0.0],
    "time": "2026-11-28T12:00Z",
}  # noqa: E731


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
    meta = pipeline.run_live(
        client, store, out, StaticMask.empty(), now=ts("2026-11-28 12:00"), wind_fetch=FAKE_WIND
    )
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


def test_live_run_publishes_wind_and_caches_it_for_three_hours(tmp_path, fixtures_dir):
    calls = []

    def fetch():
        calls.append(1)
        return FAKE_WIND()

    for minutes in (0, 60, 200):
        responses.reset()
        _register_all(fixtures_dir)
        responses.start()
        client = FirmsClient("K", retries=1, backoff=0, sleep=lambda s: None)
        now = ts("2026-11-28 12:00") + minutes * 60
        pipeline.run_live(
            client,
            tmp_path / "store.csv.gz",
            tmp_path / "site",
            StaticMask.empty(),
            now=now,
            wind_fetch=fetch,
        )
        responses.stop()
    assert len(calls) == 2  # t=0 and t=200 min; t=60 reuses the cached field
    assert json.loads((tmp_path / "site" / "live" / "wind.json").read_text())["u"] == [1.0]


def test_wind_failure_never_fails_the_run(tmp_path):
    def boom():
        raise RuntimeError("open-meteo down")

    assert pipeline.refresh_wind(tmp_path / "wind.json", ts("2026-11-28 12:00"), boom) is None


@responses.activate
def test_live_run_drops_detections_outside_canada(tmp_path, fixtures_dir):
    from firewatch import detections as D
    from firewatch.region import Region

    _register_all(fixtures_dir)
    client = FirmsClient("K", retries=1, backoff=0, sleep=lambda s: None)
    store = tmp_path / "store.csv.gz"
    region = Region.from_geojson(REPO / "data" / "canada.geojson")
    pipeline.run_live(
        client,
        store,
        tmp_path / "site",
        StaticMask.empty(),
        now=ts("2026-11-28 12:00"),
        region=region,
        wind_fetch=FAKE_WIND,
    )
    kept = D.load(store)
    assert len(kept) > 0
    assert region.contains(kept.lat.to_numpy(), kept.lon.to_numpy()).all()
    # the fixtures include North Dakota and Indiana detections
    assert not ((kept.lat < 49) & (kept.lon < -95) & (kept.lon > -104)).any()


def _replay(tmp_path, rows, nfdb=None):
    src = tmp_path / "src"
    src.mkdir()
    (src / "VIIRS_NOAA20_NRT.csv").write_text(
        "latitude,longitude,acq_date,acq_time,confidence,frp,scan,track\n" + "".join(rows)
    )
    if nfdb:
        (src / "nfdb.csv").write_text("fire_id,name,agency,lat,lon,start,size_ha,cause\n" + nfdb)
    cfg = {
        "id": "test-fire",
        "title": "Test",
        "summary": "s",
        "window_end": "2016-05-07T23:59:59Z",
        "days": 8,
        "bbox": [-120, 52, -105, 60],
    }
    return cfg, src


def test_replay_scores_a_historic_week_with_its_official_record(tmp_path):
    rows = [
        "56.70,-111.30,2016-05-03,2130,h,300,0.4,0.4\n",
        "56.71,-111.29,2016-05-03,2132,h,250,0.4,0.4\n",
        "50.00,-100.00,2016-05-03,2130,h,10,0.4,0.4\n",  # outside the replay box
        "56.70,-111.30,2016-05-09,2130,h,10,0.4,0.4\n",  # after the window
    ]
    cfg, src = _replay(
        tmp_path, rows, nfdb="MWF009,Horse River,AB,56.67,-111.46,2016-05-01,485123.6,U\n"
    )
    meta = pipeline.run_replay(cfg, src, tmp_path / "site", StaticMask.empty())
    data = json.loads((tmp_path / "site" / "replays" / "test-fire.json").read_text())
    jsonschema.validate(data, SCHEMA)
    assert len(data["raw"]["lat"]) == 2
    (eid,) = data["events"]["id"]
    assert data["breakdown"][eid]["record"]["fire_id"] == "MWF009"
    assert data["breakdown"][eid]["shape"]["hull"][0] == data["breakdown"][eid]["shape"]["hull"][-1]
    assert meta["mode"] == "replay" and meta["window"]["to"] == "2016-05-07T23:59:59Z"
    assert meta["replay"]["title"] == "Test"


@pytest.mark.slow
def test_bundled_replays_build_fast_and_small(tmp_path):
    from firewatch.region import Region

    start = time.perf_counter()
    metas = pipeline.run_all_replays(
        REPO / "data" / "replays",
        tmp_path,
        StaticMask.empty(),
        region=Region.from_geojson(REPO / "data" / "canada.geojson"),
    )
    assert time.perf_counter() - start < 30
    assert [m["replay"]["id"] for m in metas] == ["fort-mcmurray-2016", "nwt-2023"]
    assert (
        json.loads((tmp_path / "replays" / "index.json").read_text())[0]["id"]
        == "fort-mcmurray-2016"
    )
    for m in metas:
        body = (tmp_path / "replays" / f"{m['replay']['id']}.json").read_bytes()
        assert len(gzip.compress(body)) < 2_500_000, m["replay"]["id"]
    fm = json.loads((tmp_path / "replays" / "fort-mcmurray-2016.json").read_text())
    ids = [i for i, t in zip(fm["events"]["id"], fm["events"]["tier"], strict=True) if t == 3]
    records = [fm["breakdown"][i]["record"] for i in ids if fm["breakdown"][i]["record"]]
    assert any(r["fire_id"] == "MWF009" for r in records), "Horse River fire should be matched"
