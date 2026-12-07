"""v1.1: Canada-only coverage, pixel footprints, fire geometry, records, wind, replays."""

import json

import numpy as np
import pandas as pd
import pytest
import responses

from firewatch import detections as D
from firewatch.geometry import describe_event
from firewatch.records import Records
from firewatch.region import Region
from firewatch.wind import WIND_URL, fetch_wind_grid, grid_points
from tests.conftest import REPO, det, frame, north_km, ts

N20, N21, MODIS = "VIIRS_NOAA20_NRT", "VIIRS_NOAA21_NRT", "MODIS_NRT"


# ---------------------------------------------------------------- region
@pytest.fixture(scope="module")
def canada():
    return Region.from_geojson(REPO / "data" / "canada.geojson")


@pytest.mark.parametrize(
    "name, lat, lon, inside",
    [
        ("Fort McMurray", 56.73, -111.38, True),
        ("Vancouver", 49.28, -123.12, True),
        ("Windsor ON", 42.30, -83.02, True),
        ("Yellowknife", 62.45, -114.37, True),
        ("Bismarck ND", 46.81, -100.78, False),
        ("Detroit MI", 42.33, -83.05, False),
        ("Seattle WA", 47.61, -122.33, False),
        ("Chicago steel mills IN", 41.64, -87.47, False),
        ("Juneau AK", 58.30, -134.42, False),
    ],
)
def test_region_contains(canada, name, lat, lon, inside):
    assert bool(canada.contains(np.array([lat]), np.array([lon]))[0]) is inside, name


def test_region_is_vectorised_and_fast(canada):
    import time

    rng = np.random.default_rng(0)
    lat, lon = rng.uniform(41, 70, 50_000), rng.uniform(-141, -52, 50_000)
    t = time.perf_counter()
    out = canada.contains(lat, lon)
    assert time.perf_counter() - t < 2.0
    assert 0.3 < out.mean() < 0.9


def test_region_filter_drops_rows_outside(canada):
    df = frame(
        det(N20, 56.73, -111.38, "2025-08-15 10:00"), det(N20, 46.81, -100.78, "2025-08-15 10:00")
    )
    assert len(canada.filter(df)) == 1


# ---------------------------------------------------------------- pixel size
def test_detections_keep_pixel_footprint_in_km(fixtures_dir):
    raw = pd.read_csv(fixtures_dir / "VIIRS_NOAA20_NRT.csv", dtype=str)
    df = D.from_firms_frame(raw, N20)
    assert {"scan", "track"} <= set(df.columns)
    assert abs(df.iloc[0].scan - 0.58) < 1e-9 and abs(df.iloc[0].track - 0.52) < 1e-9


def test_landsat_footprint_is_30m(fixtures_dir):
    raw = pd.read_csv(fixtures_dir / "LANDSAT_NRT.csv", dtype=str)
    df = D.from_firms_frame(raw, "LANDSAT_NRT")
    assert (df.scan == 0.03).all() and (df.track == 0.03).all()


# ---------------------------------------------------------------- geometry
def growing_fire():
    """A fire that spreads ~5 km north per day over three days."""
    rows = []
    for day in range(3):
        for k in range(6):
            when = ts(f"2025-08-{13 + day:02d} 10:00") + k * 600
            rows.append(
                det(
                    N20,
                    north_km(55.0, day * 5 + k * 0.4),
                    -115.0 + k * 0.004,
                    when,
                    "h",
                    frp=10 + day * 20,
                )
            )
        rows.append(
            det(
                N21,
                north_km(55.0, day * 5 + 1),
                -115.0,
                ts(f"2025-08-{13 + day:02d} 20:00"),
                "n",
                frp=15,
            )
        )
    df = frame(*rows)
    df["scan"], df["track"] = 0.4, 0.4
    return df


def test_event_outline_is_a_closed_polygon_around_all_detections():
    g = describe_event(growing_fire())
    hull = g["hull"]
    assert hull[0] == hull[-1] and len(hull) >= 4
    lats = [p[1] for p in hull]
    assert min(lats) <= 55.0 and max(lats) >= north_km(55.0, 12)


def test_daily_rings_grow_and_are_ordered_oldest_first():
    rings = describe_event(growing_fire())["rings"]
    assert [r["day"] for r in rings] == ["2025-08-13", "2025-08-14", "2025-08-15"]
    # each ring is cumulative: it contains everything burned up to that day
    tops = [max(p[1] for p in r["hull"]) for r in rings]
    assert tops == sorted(tops)


def test_spread_direction_and_rate():
    s = describe_event(growing_fire())["spread"]
    assert s["direction"] == "N"
    assert 3.5 < s["km_per_day"] < 6.5


def test_no_spread_for_a_one_day_fire():
    df = growing_fire()
    one_day = df[df.t < ts("2025-08-14 00:00")]
    assert describe_event(one_day)["spread"] is None


def test_growth_series_per_satellite_pass():
    series = describe_event(growing_fire())["series"]
    # 3 days x 2 passes (N20 morning, N21 evening)
    assert len(series) == 6
    t, n, frp, area = zip(*series, strict=True)
    assert list(t) == sorted(t)
    assert list(area) == sorted(area)  # cumulative pixel area never shrinks
    assert area[-1] > 0 and max(frp) >= 50


def test_single_detection_geometry_is_a_small_square():
    df = frame(det(N20, 55.0, -115.0, "2025-08-15 10:00"))
    df["scan"], df["track"] = 0.4, 0.4
    g = describe_event(df)
    assert len(g["hull"]) == 5 and g["rings"][0]["day"] == "2025-08-15"


# ---------------------------------------------------------------- places nearby
def test_nearby_communities_sorted_by_distance():
    from firewatch.places import Places

    p = Places(
        pd.DataFrame(
            {
                "name": ["A", "B", "C", "D"],
                "admin": ["AB"] * 4,
                "lat": [55.1, 55.3, 56.0, 60.0],
                "lon": [-115.0, -115.0, -115.0, -115.0],
                "pop": [10, 2000, 50, 9],
            }
        )
    )
    near = p.nearby(55.0, -115.0, k=3)
    assert [n["name"] for n in near] == ["A, AB", "B, AB", "C, AB"]
    assert near[0]["km"] == 11 and near[0]["direction"] == "N"


# ---------------------------------------------------------------- official records
def test_records_match_the_nearest_reported_fire_in_time_and_space():
    recs = Records(
        pd.DataFrame(
            {
                "fire_id": ["MWF009", "FAR01"],
                "name": ["Horse River", ""],
                "agency": ["AB", "AB"],
                "lat": [56.65, 59.0],
                "lon": [-111.21, -112.0],
                "start": ["2016-05-01", "2016-05-02"],
                "size_ha": [485123.6, 12.0],
                "cause": ["U", "H"],
            }
        )
    )
    m = recs.match(56.70, -111.30, ts("2016-05-04 10:00"))
    assert m["fire_id"] == "MWF009" and m["size_ha"] == 485123.6 and m["km"] < 10
    assert recs.match(50.0, -100.0, ts("2016-05-04 10:00")) is None
    assert recs.match(56.70, -111.30, ts("2016-09-01 10:00")) is None  # long after the report


# ---------------------------------------------------------------- wind
def test_grid_points_cover_canada_box():
    lats, lons = grid_points(step=4)
    assert min(lats) == 42 and max(lats) >= 78 and min(lons) == -140 and max(lons) >= -56
    assert len(lats) == len(lons)


@responses.activate
def test_fetch_wind_grid_returns_u_v_components():
    lats, lons = [42, 46], [-140, -136]
    responses.get(
        WIND_URL,
        json=[
            {
                "current": {
                    "time": "2026-11-28T22:30",
                    "wind_speed_10m": 10.0,
                    "wind_direction_10m": 270,
                }
            },
            {
                "current": {
                    "time": "2026-11-28T22:30",
                    "wind_speed_10m": 5.0,
                    "wind_direction_10m": 0,
                }
            },
        ],
    )
    g = fetch_wind_grid(lats, lons)
    # meteorological direction = where wind comes FROM: 270 (west) blows toward the east
    assert g["u"][0] == pytest.approx(10.0, abs=1e-6) and g["v"][0] == pytest.approx(0.0, abs=1e-6)
    assert g["u"][1] == pytest.approx(0.0, abs=1e-6) and g["v"][1] == pytest.approx(-5.0, abs=1e-6)
    assert g["time"] == "2026-11-28T22:30Z" and g["lat"] == lats


# ---------------------------------------------------------------- replays
def test_replay_manifest_lists_past_fires():
    idx = json.loads((REPO / "data" / "replays" / "index.json").read_text())
    ids = [r["id"] for r in idx]
    assert ids == ["fort-mcmurray-2016", "nwt-2023"]
    for r in idx:
        assert {"id", "title", "summary", "window_end", "bbox", "days"} <= set(r)
        assert (REPO / "data" / "replays" / r["id"]).is_dir()


# ---------------------------------------------------------------- v2 M0
def test_raw_detections_flag_known_heat_sources():
    from firewatch.export import build_payload
    from firewatch.static_mask import StaticMask, cell_index

    i, j = cell_index(np.array([55.0]), np.array([-115.0]))
    mask = StaticMask({(int(i[0]), int(j[0]))})
    df = frame(
        det("VIIRS_NOAA20_NRT", 55.0, -115.0, "2025-08-15 10:00", "h", 20),
        det("VIIRS_NOAA20_NRT", 60.0, -120.0, "2025-08-15 11:00", "h", 20),
    )
    raw = build_payload(df, mask, now=ts("2025-08-15 12:00"), mode="live", days=8)["raw"]
    flags = dict(zip(raw["lat"], raw["m"], strict=True))
    assert flags == {55.0: 1, 60.0: 0}


def test_sensor_state_marks_a_feed_offline_after_seven_days_without_data(tmp_path):
    from firewatch import pipeline

    now = ts("2026-11-28 12:00")
    path = tmp_path / "sensors.json"
    store = frame(det("VIIRS_NOAA20_NRT", 55.0, -115.0, "2026-11-28 10:00", "h", 20))
    # first sighting of the state: nothing is offline yet, we have not watched long enough
    state = pipeline.update_sensor_state(path, store, now)
    status = {s["id"]: s for s in pipeline._sensor_status(store, {}, state, now)}
    assert status["VIIRS_SNPP_NRT"]["status"] == "empty"
    assert status["VIIRS_NOAA20_NRT"]["status"] == "ok"
    # eight days later, still nothing from S-NPP while NOAA-20 keeps reporting
    later = now + 8 * 86400
    store2 = frame(det("VIIRS_NOAA20_NRT", 55.0, -115.0, "2026-12-06 10:00", "h", 20))
    state = pipeline.update_sensor_state(path, store2, later)
    status = {s["id"]: s for s in pipeline._sensor_status(store2, {}, state, later)}
    assert status["VIIRS_SNPP_NRT"]["status"] == "offline"
    assert status["VIIRS_NOAA20_NRT"]["status"] == "ok"
    assert state["VIIRS_NOAA20_NRT"]["last_seen"] == ts("2026-12-06 10:00")


def test_a_failing_feed_stays_down_not_offline(tmp_path):
    from firewatch import pipeline

    now = ts("2026-11-28 12:00")
    state = {"MODIS_NRT": {"last_seen": None, "since": now - 30 * 86400}}
    status = {
        s["id"]: s
        for s in pipeline._sensor_status(frame(), {"MODIS_NRT": ("down", "HTTP 500")}, state, now)
    }
    assert status["MODIS_NRT"]["status"] == "down"


@responses.activate
def test_live_run_keeps_its_state_files_beside_the_store(tmp_path, fixtures_dir):
    """CI saves the whole store folder on the `data` branch, so wind and sensor state live there."""
    from firewatch import pipeline
    from firewatch.firms import FirmsClient
    from firewatch.static_mask import StaticMask
    from tests.test_export_and_pipeline import FAKE_WIND, _register_all

    _register_all(fixtures_dir)
    store = tmp_path / "store" / "detections.csv.gz"
    client = FirmsClient("K", retries=1, backoff=0, sleep=lambda s: None)
    pipeline.run_live(
        client,
        store,
        tmp_path / "site",
        StaticMask.empty(),
        now=ts("2026-11-28 12:00"),
        wind_fetch=FAKE_WIND,
    )
    names = sorted(p.name for p in store.parent.iterdir())
    assert names == ["detections.csv.gz", "season.json", "sensors.json", "wind.json"]
