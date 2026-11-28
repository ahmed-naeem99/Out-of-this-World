import json

import numpy as np
import pandas as pd

from firewatch.static_mask import StaticMask, build_mask, cell_index


def history(points):
    """points: list of (lat, lon, 'YYYY-MM-DD')."""
    return pd.DataFrame(
        {
            "lat": [p[0] for p in points],
            "lon": [p[1] for p in points],
            "t": [int(pd.Timestamp(p[2], tz="UTC").timestamp()) for p in points],
        }
    )


def test_cell_index_is_floor_on_a_0_02_degree_grid():
    i, j = cell_index(np.array([55.019, 55.021, -0.001]), np.array([-115.001, -114.999, 0.0]))
    assert i.tolist() == [2750, 2751, -1]
    assert j.tolist() == [-5751, -5750, 0]


def test_flare_seen_in_many_months_across_years_is_masked():
    pts = [(56.97, -111.47, f"{y}-{m:02d}-10") for y in (2019, 2020, 2021) for m in (1, 6)]
    mask = build_mask(history(pts), min_years=3, min_months=4)
    assert mask.contains(np.array([56.97]), np.array([-111.47]))[0]


def test_one_long_wildfire_season_is_not_masked():
    pts = [(58.5, -116.0, f"2023-{m:02d}-15") for m in (5, 6, 7, 8, 9)]
    mask = build_mask(history(pts), min_years=3, min_months=4)
    assert not mask.contains(np.array([58.5]), np.array([-116.0]))[0]


def test_holdover_fire_over_two_years_is_not_masked():
    pts = [
        (58.5, -116.0, d)
        for d in ("2023-06-01", "2023-07-01", "2023-08-01", "2024-04-20", "2024-05-02")
    ]
    mask = build_mask(history(pts), min_years=3, min_months=4)
    assert not mask.contains(np.array([58.5]), np.array([-116.0]))[0]


def test_dilation_covers_neighbouring_cells():
    pts = [(56.97, -111.47, f"{y}-{m:02d}-10") for y in (2019, 2020, 2021) for m in (1, 6)]
    mask = build_mask(history(pts), min_years=3, min_months=4, dilate=1)
    assert mask.contains(np.array([56.97 + 0.02]), np.array([-111.47 - 0.02]))[0]
    assert not mask.contains(np.array([56.97 + 0.06]), np.array([-111.47]))[0]


def test_json_round_trip(tmp_path):
    mask = StaticMask({(2750, -5751), (1, 2)}, meta={"source": "test"})
    p = tmp_path / "m.json"
    p.write_text(json.dumps(mask.to_json()))
    back = StaticMask.from_json(json.loads(p.read_text()))
    assert back.cells == mask.cells and back.meta["source"] == "test"


def test_empty_mask_contains_nothing():
    assert not StaticMask.empty().contains(np.array([55.0]), np.array([-115.0])).any()
