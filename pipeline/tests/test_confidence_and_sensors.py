import pytest

from firewatch.confidence import is_recognized, normalize
from firewatch.sensors import SENSORS, pair_threshold


@pytest.mark.parametrize(
    "raw, expected",
    [
        ("h", 1.0),
        ("H", 1.0),
        ("high", 1.0),
        (" High ", 1.0),
        ("n", 0.7),
        ("nominal", 0.7),
        ("NOMINAL", 0.7),  # AUDIT C1: 'l' in 'nominal'
        ("m", 0.7),
        ("M", 0.7),
        ("medium", 0.7),  # Landsat
        ("l", 0.2),
        ("L", 0.2),
        ("low", 0.2),
        ("100", 1.0),
        ("85", 1.0),
        (85, 1.0),
        (85.0, 1.0),
        ("84", 0.7),
        ("60", 0.7),
        ("71", 0.7),
        ("10.0000", 0.2),
        ("59", 0.2),
        ("0", 0.2),
        (0, 0.2),
    ],
)
def test_normalize_known_values(raw, expected):
    assert normalize(raw) == expected


@pytest.mark.parametrize("raw", [None, "", "x", "hello", float("nan"), "-5", "101"])
def test_unrecognised_values_score_low_and_are_flagged(raw):
    assert normalize(raw) == 0.2
    assert not is_recognized(raw)


def test_recognised_values_flagged_as_recognised():
    for raw in ["h", "nominal", "M", "100", 42]:
        assert is_recognized(raw)


def test_sensor_table_matches_firms_products():
    assert set(SENSORS) == {
        "VIIRS_NOAA20_NRT",
        "VIIRS_NOAA21_NRT",
        "VIIRS_SNPP_NRT",
        "MODIS_NRT",
        "LANDSAT_NRT",
        "GOES_NRT",
    }
    assert SENSORS["GOES_NRT"].max_days == 2
    assert all(s.max_days <= 5 for s in SENSORS.values())
    assert not SENSORS["GOES_NRT"].scored
    assert all(SENSORS[s].scored for s in SENSORS if s != "GOES_NRT")
    assert {s.family for s in SENSORS.values()} == {"viirs", "modis", "landsat", "goes"}


@pytest.mark.parametrize(
    "a, b, expected",
    [
        ("viirs", "viirs", (5.0, 360)),
        ("viirs", "modis", (3.0, 180)),
        ("modis", "viirs", (3.0, 180)),
        ("viirs", "landsat", (1.0, 4320)),
        ("modis", "landsat", (1.0, 4320)),
        ("modis", "modis", (3.0, 180)),
        ("landsat", "landsat", (1.0, 4320)),
    ],
)
def test_pair_thresholds_use_the_stricter_distance_family(a, b, expected):
    assert pair_threshold(a, b) == expected
