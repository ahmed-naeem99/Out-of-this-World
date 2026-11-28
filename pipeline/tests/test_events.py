import numpy as np

from firewatch.events import SCORING_WINDOW_S, build_events
from firewatch.static_mask import StaticMask, cell_index
from tests.conftest import det, frame, north_km, ts

N20, N21, MODIS, GOES = "VIIRS_NOAA20_NRT", "VIIRS_NOAA21_NRT", "MODIS_NRT", "GOES_NRT"


def mask_at(lat, lon):
    i, j = cell_index(np.array([lat]), np.array([lon]))
    return StaticMask({(int(i[0]), int(j[0]))})


def test_one_event_per_cluster_with_position_at_strongest_recent_detection():
    df = frame(
        det(N20, 55.0, -115.0, "2025-08-15 10:00", "n", frp=5),
        det(N21, 55.01, -115.0, "2025-08-15 11:00", "h", frp=50),
        det(N20, 60.0, -120.0, "2025-08-15 10:00", "n", frp=3),
    )
    ev = build_events(df, StaticMask.empty())
    assert len(ev) == 2
    big = max(ev, key=lambda e: e["n_det"])
    assert big["n_det"] == 2
    assert (big["lat"], big["lon"]) == (55.01, -115.0)
    assert big["t"] == ts("2025-08-15 11:00")
    assert big["first_seen"] == ts("2025-08-15 10:00")
    assert sorted(big["families"]) == ["viirs"]
    assert set(big["det_index"]) == {0, 1}


def test_events_carry_score_tier_and_breakdown():
    df = frame(
        det(N20, 55.0, -115.0, "2025-08-15 10:00", "h"),
        det(MODIS, 55.0, -115.0, "2025-08-15 10:30", "90"),
    )
    (e,) = build_events(
        df, StaticMask.empty(), weights={"viirs": 0.6, "modis": 0.2, "landsat": 0.05}
    )
    assert e["score"] == 95.0 and e["tier"] == 3  # 0.6 + 0.2 + 0.15
    assert e["breakdown"]["contributions"]
    assert e["persistent"] is False


def test_scoring_uses_only_the_last_24h_but_first_seen_keeps_history():
    # a 3-day fire: early detections chain the cluster, only the last day is scored
    start = ts("2025-08-13 00:00")
    rows = [det(N20, north_km(55.0, i * 0.5), -115.0, start + i * 5 * 3600, "h") for i in range(15)]
    df = frame(*rows)
    (e,) = build_events(df, StaticMask.empty())
    latest = max(r["t"] for r in rows)
    scored = [r for r in rows if r["t"] > latest - SCORING_WINDOW_S]
    assert e["breakdown"]["n_scored"] == len(scored)
    assert e["first_seen"] == min(r["t"] for r in rows)


def test_majority_of_detections_in_mask_marks_event_persistent():
    df = frame(
        det(N20, 56.97, -111.47, "2025-08-15 10:00", "h"),
        det(N21, 56.97, -111.47, "2025-08-15 11:00", "h"),
    )
    (e,) = build_events(df, mask_at(56.97, -111.47))
    assert e["persistent"] is True and e["breakdown"]["penalty"] < 1


def test_large_real_fire_touching_an_industrial_cell_is_not_penalised():
    # Fort McMurray case: most of the fire is outside the masked cell
    rows = [det(N20, 56.97, -111.47, "2025-08-15 10:00", "h")]
    rows += [
        det(N21, north_km(56.97, k * 0.8), -111.47, "2025-08-15 11:00", "h") for k in range(1, 6)
    ]
    (e,) = build_events(frame(*rows), mask_at(56.97, -111.47))
    assert e["persistent"] is False


def test_goes_only_detections_make_no_events():
    assert (
        build_events(frame(det(GOES, 55, -115, "2025-08-15 10:00", "90")), StaticMask.empty()) == []
    )


def test_event_ids_are_stable_and_unique():
    df = frame(
        det(N20, 55.0, -115.0, "2025-08-15 10:00"), det(N20, 60.0, -120.0, "2025-08-15 10:00")
    )
    a = build_events(df, StaticMask.empty())
    b = build_events(df.iloc[::-1].reset_index(drop=True), StaticMask.empty())
    assert {e["id"] for e in a} == {e["id"] for e in b}
    assert len({e["id"] for e in a}) == 2


def test_events_below_40_are_kept_with_tier_zero_for_the_raw_layer_counts():
    (e,) = build_events(frame(det(N20, 55, -115, "2025-08-15 10:00", "l")), StaticMask.empty())
    assert e["tier"] == 0
