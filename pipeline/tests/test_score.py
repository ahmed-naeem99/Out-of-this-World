import pytest

from firewatch.score import PENALTY, WEIGHTS, score_event, tier
from tests.conftest import det, frame

N20, N21, SNPP, MODIS, LS = (
    "VIIRS_NOAA20_NRT",
    "VIIRS_NOAA21_NRT",
    "VIIRS_SNPP_NRT",
    "MODIS_NRT",
    "LANDSAT_NRT",
)
W = {"viirs": 0.60, "modis": 0.20, "landsat": 0.05}


@pytest.mark.parametrize(
    "s, t", [(100, 3), (85, 3), (84.99, 2), (60, 2), (59.99, 1), (40, 1), (39.99, 0), (0, 0)]
)
def test_tier_boundaries(s, t):
    assert tier(s) == t


def test_single_nominal_viirs_detection():
    s, b = score_event(
        frame(det(N20, 55, -115, "2025-08-15 10:00", "n")), persistent=False, weights=W
    )
    assert s == pytest.approx(42.0)  # 0.6 * 0.7
    assert b["contributions"] == [
        {"family": "viirs", "weight": 0.6, "confidence": 0.7, "points": pytest.approx(42.0)}
    ]


def test_noaa21_and_snpp_validate_without_noaa20():
    # AUDIT C3: the old system needed NOAA-20 as primary
    df = frame(
        det(N21, 55, -115, "2025-08-15 10:00", "h"),
        det(SNPP, 55, -115, "2025-08-15 10:30", "h"),
        det(N21, 55, -115, "2025-08-15 20:00", "n"),
    )
    s, _ = score_event(df, persistent=False, weights=W)
    # base 0.6*1.0 + dup 0.2*0.6*1.0*2 = 0.24 capped to 0.20 + triple-pass 0.15
    assert s == pytest.approx(95.0)
    assert tier(s) == 3


def test_multi_family_bonus_and_breakdown_sum_to_score():
    df = frame(
        det(N20, 55, -115, "2025-08-15 10:00", "n"), det(MODIS, 55, -115, "2025-08-15 11:00", "80")
    )
    s, b = score_event(df, persistent=False, weights=W)
    # 0.6*0.7 + 0.2*0.7 + multi 0.15
    assert s == pytest.approx(71.0)
    total = sum(c["points"] for c in b["contributions"]) + sum(x["points"] for x in b["bonuses"])
    assert total * b["penalty"] == pytest.approx(s)
    assert {x["kind"] for x in b["bonuses"]} == {"multi_sensor"}


def test_triple_pass_counts_distinct_overpasses_not_pixels():
    one_pass = frame(*[det(N20, 55 + i * 0.003, -115, "2025-08-15 10:00", "n") for i in range(5)])
    _, b = score_event(one_pass, persistent=False, weights=W)
    assert "triple_pass" not in {x["kind"] for x in b["bonuses"]}
    three = frame(
        det(N20, 55, -115, "2025-08-15 10:00"),
        det(N21, 55, -115, "2025-08-15 10:50"),
        det(N20, 55, -115, "2025-08-15 21:00"),
    )
    _, b = score_event(three, persistent=False, weights=W)
    assert "triple_pass" in {x["kind"] for x in b["bonuses"]}


def test_duplicate_bonus_is_capped():
    df = frame(*[det(N20, 55 + i * 0.003, -115, "2025-08-15 10:00", "h") for i in range(50)])
    _, b = score_event(df, persistent=False, weights=W)
    dup = [x for x in b["bonuses"] if x["kind"] == "extra_detections"][0]
    assert dup["points"] == pytest.approx(20.0)


def test_persistent_heat_source_is_penalised_and_flagged_not_vetoed():
    df = frame(
        det(N20, 57.0, -111.4, "2025-08-15 10:00", "h"),
        det(N21, 57.0, -111.4, "2025-08-15 11:00", "h"),
        det(MODIS, 57.0, -111.4, "2025-08-15 11:00", "100"),
    )
    clean, _ = score_event(df, persistent=False, weights=W)
    s, b = score_event(df, persistent=True, weights=W)
    assert clean == 100.0
    assert b["penalty"] == PENALTY and b["persistent_heat_source"] is True
    # raw total 0.6 + 0.2 + dup 0.12 + multi 0.15 = 1.07; penalty applies before the cap
    assert s == pytest.approx(107.0 * PENALTY)
    assert s > 10.0  # never the old hard veto


def test_score_is_capped_at_100():
    df = frame(
        *[det(N20, 55, -115, f"2025-08-15 {h:02d}:00", "h") for h in (1, 5, 9)],
        det(MODIS, 55, -115, "2025-08-15 09:30", "100"),
        det(LS, 55, -115, "2025-08-15 18:00", "H"),
    )
    s, _ = score_event(df, persistent=False, weights=W)
    assert s == 100.0


def test_no_viirs_event_uses_modis_primary_weights():
    df = frame(det(MODIS, 55, -115, "2025-08-15 10:00", "100"))
    s, b = score_event(df, persistent=False, weights=W)
    assert b["weight_set"] == "modis_primary"
    assert s == pytest.approx(70.0)


def test_landsat_only_low_confidence_is_filtered():
    s, _ = score_event(
        frame(det(LS, 55, -115, "2025-08-15 10:00", "L")), persistent=False, weights=W
    )
    assert tier(s) == 0


def test_default_weights_are_the_validated_set():
    assert set(WEIGHTS) == {"viirs", "modis", "landsat"}
    assert sum(WEIGHTS.values()) <= 1.0 + 1e-9
