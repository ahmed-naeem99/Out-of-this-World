import io

import pandas as pd

from firewatch import detections as D
from tests.conftest import det, frame, ts


def read_fixture(fixtures_dir, sensor):
    return pd.read_csv(fixtures_dir / f"{sensor}.csv", dtype=str)


def test_parses_viirs_csv_into_normalised_rows(fixtures_dir):
    df = D.from_firms_frame(read_fixture(fixtures_dir, "VIIRS_NOAA20_NRT"), "VIIRS_NOAA20_NRT")
    assert list(df.columns) == D.COLUMNS
    assert len(df) == 8
    first = df.iloc[0]
    assert first.sensor == "VIIRS_NOAA20_NRT" and first.family == "viirs"
    assert abs(first.lat - 45.95711) < 1e-9 and abs(first.lon + 97.22031) < 1e-9
    # acq_time "754" is 07:54 UTC, not 75:4
    assert first.t == ts("2026-11-28 07:54")
    assert first.conf_raw == "n" and first.conf == 0.7
    assert abs(first.frp - 0.64) < 1e-9


def test_parses_landsat_without_frp(fixtures_dir):
    df = D.from_firms_frame(read_fixture(fixtures_dir, "LANDSAT_NRT"), "LANDSAT_NRT")
    assert len(df) == 8
    assert df.family.eq("landsat").all()
    assert df.frp.isna().all()
    assert set(df.conf_raw) <= {"H", "M", "L"}


def test_parses_numeric_confidence_for_modis_and_goes(fixtures_dir):
    modis = D.from_firms_frame(read_fixture(fixtures_dir, "MODIS_NRT"), "MODIS_NRT")
    goes = D.from_firms_frame(read_fixture(fixtures_dir, "GOES_NRT"), "GOES_NRT")
    assert modis.conf.between(0.2, 1.0).all() and len(modis) == 8
    assert goes.family.eq("goes").all() and len(goes) == 8
    # GOES acq_time "1" means 00:01
    assert goes.iloc[0].t == ts("2026-11-28 00:01")


def test_empty_csv_gives_empty_frame_with_columns(fixtures_dir):
    df = D.from_firms_frame(read_fixture(fixtures_dir, "VIIRS_SNPP_NRT"), "VIIRS_SNPP_NRT")
    assert df.empty and list(df.columns) == D.COLUMNS


def test_rows_with_bad_coordinates_or_times_are_dropped():
    raw = pd.read_csv(
        io.StringIO(
            "latitude,longitude,acq_date,acq_time,confidence,frp\n"
            "55.1,-115.2,2025-08-15,1430,h,10\n"
            "abc,-115.2,2025-08-15,1430,h,10\n"
            "55.1,-115.2,not-a-date,1430,h,10\n"
            "95.0,-115.2,2025-08-15,1430,h,10\n"
            "55.1,-115.2,2025-08-15,2561,h,10\n"
        ),
        dtype=str,
    )
    df = D.from_firms_frame(raw, "VIIRS_NOAA20_NRT")
    assert len(df) == 1


def test_merge_deduplicates_on_sensor_position_time():
    a = frame(det("VIIRS_NOAA20_NRT", 55, -115, "2025-08-15 14:30"))
    b = frame(
        det("VIIRS_NOAA20_NRT", 55, -115, "2025-08-15 14:30"),
        det("VIIRS_NOAA21_NRT", 55, -115, "2025-08-15 14:30"),
    )
    merged = D.merge(a, b)
    assert len(merged) == 2


def test_merge_with_empty_store():
    b = frame(det("VIIRS_NOAA20_NRT", 55, -115, "2025-08-15 14:30"))
    assert len(D.merge(D.empty(), b)) == 1
    assert len(D.merge(b, D.empty())) == 1


def test_prune_keeps_only_the_window():
    now = ts("2025-08-17 12:00")
    df = frame(
        det("VIIRS_NOAA20_NRT", 55, -115, "2025-08-09 11:59"),
        det("VIIRS_NOAA20_NRT", 55, -115, "2025-08-09 12:01"),
        det("VIIRS_NOAA20_NRT", 55, -115, "2025-08-17 11:00"),
    )
    assert len(D.prune(df, now, days=8)) == 2


def test_save_and_load_round_trip(tmp_path):
    df = frame(
        det("VIIRS_NOAA20_NRT", 55.123456, -115.5, "2025-08-15 14:30", "h", 12.5),
        det("LANDSAT_NRT", 55.2, -115.4, "2025-08-15 18:00", "M", float("nan")),
    )
    path = tmp_path / "store.csv.gz"
    D.save(df, path)
    back = D.load(path)
    pd.testing.assert_frame_equal(back.reset_index(drop=True), df.reset_index(drop=True))


def test_load_missing_file_returns_empty(tmp_path):
    df = D.load(tmp_path / "nope.csv.gz")
    assert df.empty and list(df.columns) == D.COLUMNS
