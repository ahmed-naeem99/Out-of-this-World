import numpy as np

from firewatch.cluster import cluster
from tests.conftest import det, frame, north_km

N20, N21, SNPP, MODIS, LS, GOES = (
    "VIIRS_NOAA20_NRT",
    "VIIRS_NOAA21_NRT",
    "VIIRS_SNPP_NRT",
    "MODIS_NRT",
    "LANDSAT_NRT",
    "GOES_NRT",
)


def same(labels, i, j):
    return labels[i] >= 0 and labels[i] == labels[j]


def test_detections_either_side_of_an_old_grid_line_merge():
    # 0.01 deg grid split these in the old validator; they are ~110 m apart
    df = frame(
        det(N20, 55.0049, -115.0, "2025-08-15 10:00"), det(N21, 55.0051, -115.0, "2025-08-15 10:40")
    )
    labels = cluster(df)
    assert same(labels, 0, 1)


def test_fire_across_utc_midnight_is_one_cluster():
    df = frame(
        det(N20, 55.0, -115.0, "2025-08-15 22:30"), det(N21, 55.001, -115.0, "2025-08-16 01:30")
    )
    assert same(cluster(df), 0, 1)


def test_viirs_pair_within_5km_and_6h_links():
    df = frame(
        det(N20, 55.0, -115.0, "2025-08-15 10:00"),
        det(N21, north_km(55.0, 4.9), -115.0, "2025-08-15 15:59"),
    )
    assert same(cluster(df), 0, 1)


def test_viirs_pair_beyond_distance_threshold_does_not_link():
    df = frame(
        det(N20, 55.0, -115.0, "2025-08-15 10:00"),
        det(N21, north_km(55.0, 5.2), -115.0, "2025-08-15 10:30"),
    )
    labels = cluster(df)
    assert not same(labels, 0, 1)


def test_viirs_pair_beyond_time_threshold_does_not_link():
    # 3 km apart: inside the 5 km window but outside the 1.5 km continuity link
    df = frame(
        det(N20, 55.0, -115.0, "2025-08-15 10:00"),
        det(N21, north_km(55.0, 3.0), -115.0, "2025-08-15 16:01"),
    )
    assert not same(cluster(df), 0, 1)


def test_fire_seen_on_consecutive_days_at_the_same_spot_is_one_event():
    # the overnight gap between passes is > 6 h; continuity links the same spot up to 36 h
    df = frame(
        det(N20, 55.0, -115.0, "2025-08-15 20:00"),
        det(N21, north_km(55.0, 1.2), -115.0, "2025-08-16 09:30"),
        det(N20, north_km(55.0, 2.0), -115.0, "2025-08-17 08:00"),
    )
    labels = cluster(df)
    assert same(labels, 0, 1) and same(labels, 1, 2)


def test_continuity_does_not_reach_two_days_back():
    df = frame(
        det(N20, 55.0, -115.0, "2025-08-15 08:00"), det(N21, 55.0, -115.0, "2025-08-16 20:30")
    )
    assert not same(cluster(df), 0, 1)


def test_modis_uses_its_own_tighter_threshold_against_viirs():
    df = frame(
        det(N20, 55.0, -115.0, "2025-08-15 10:00"),
        det(MODIS, north_km(55.0, 2.9), -115.0, "2025-08-15 12:59"),  # links: 3 km / 3 h
        det(MODIS, north_km(55.0, -3.5), -115.0, "2025-08-15 10:00"),  # 3.5 km: too far for MODIS
    )
    labels = cluster(df)
    assert same(labels, 0, 1)
    assert not same(labels, 0, 2)


def test_landsat_links_over_72h_but_only_within_1km():
    df = frame(
        det(N20, 55.0, -115.0, "2025-08-15 10:00"),
        det(LS, north_km(55.0, 0.9), -115.0, "2025-08-17 18:00"),
        det(LS, north_km(55.0, -1.5), -115.0, "2025-08-15 10:00"),
    )
    labels = cluster(df)
    assert same(labels, 0, 1)
    assert not same(labels, 0, 2)


def test_links_are_transitive():
    df = frame(
        det(N20, 55.0, -115.0, "2025-08-15 10:00"),
        det(N21, north_km(55.0, 4.0), -115.0, "2025-08-15 11:00"),
        det(SNPP, north_km(55.0, 8.0), -115.0, "2025-08-15 12:00"),
    )
    labels = cluster(df)
    assert same(labels, 0, 2)


def test_goes_is_not_clustered():
    df = frame(
        det(N20, 55.0, -115.0, "2025-08-15 10:00"), det(GOES, 55.0, -115.0, "2025-08-15 10:00")
    )
    labels = cluster(df)
    assert labels[1] == -1 and labels[0] >= 0


def test_isolated_detection_is_its_own_cluster_and_labels_are_dense():
    df = frame(
        det(N20, 55.0, -115.0, "2025-08-15 10:00"),
        det(N20, 60.0, -120.0, "2025-08-15 10:00"),
        det(N21, 55.0, -115.0, "2025-08-15 11:00"),
    )
    labels = cluster(df)
    assert sorted(set(labels.tolist())) == [0, 1]


def test_empty_input():
    assert cluster(frame()).shape == (0,)


def test_longitude_scaling_accounts_for_latitude():
    # at 60N one degree of longitude is ~55.7 km, so 0.08 deg is ~4.5 km -> links
    df = frame(
        det(N20, 60.0, -115.0, "2025-08-15 10:00"), det(N21, 60.0, -115.08, "2025-08-15 10:30")
    )
    assert same(cluster(df), 0, 1)


def test_dense_cluster_is_fast():
    import time

    rng = np.random.default_rng(1)
    n = 20000
    rows = [
        det(
            N20 if i % 2 else N21,
            55 + rng.normal(0, 0.05),
            -115 + rng.normal(0, 0.08),
            1755252000 + int(rng.integers(0, 86400)),
        )
        for i in range(n)
    ]
    df = frame(*rows)
    start = time.perf_counter()
    labels = cluster(df)
    # guards against quadratic blow-up (which takes minutes), not exact speed: shared CI
    # runners vary ~3x, and a 5 s budget failed at 5.2 s on a busy runner
    assert time.perf_counter() - start < 20
    assert (labels >= 0).all()
