"""M4: one summary per fire for the whole season (docs/M4_DESIGN.md)."""

import json

import jsonschema

from firewatch import season as S
from tests.conftest import ts

NOW = ts("2026-07-10 12:00")
T0 = NOW - 8 * 86400


def m(epoch):  # payload times are minutes after t0
    return (epoch - T0) // 60


def payload(*events, now=NOW):
    """A minimal live payload with the event columns and breakdown the season reads."""
    t0 = now - 8 * 86400
    cols = {
        k: []
        for k in ("id", "lat", "lon", "t", "first_seen", "score", "tier", "n_det", "frp", "place")
    }
    breakdown = {}
    for ev in events:
        e = {
            "lat": 55.0,
            "lon": -115.0,
            "score": 90.0,
            "tier": 3,
            "n_det": 10,
            "frp": 50.0,
            "place": "near X, AB",
        }
        e.update(ev)
        for k in ("id", "lat", "lon", "score", "tier", "n_det", "frp", "place"):
            cols[k].append(e[k])
        cols["t"].append((e["t"] - t0) // 60)
        cols["first_seen"].append((e["first_seen"] - t0) // 60)
        d = 0.01
        breakdown[e["id"]] = {
            "shape": {
                "hull": [
                    [e["lon"] - d, e["lat"] - d],
                    [e["lon"] + d, e["lat"] - d],
                    [e["lon"] + d, e["lat"] + d],
                ],
                "series": [[0, 3, 10.0, e.get("area", 100)]],
            },
            "record": e.get("record"),
        }
    return {"generated_at": "x", "t0": t0, "events": cols, "breakdown": breakdown}


def ev(**kw):
    base = {"id": "a", "t": NOW - 3600, "first_seen": NOW - 86400}
    base.update(kw)
    return base


def test_visible_fires_enter_the_season_and_tier_zero_does_not():
    s, archived = S.update_season(None, payload(ev(), ev(id="z", tier=0, lat=60.0)), NOW)
    assert archived is None and s["year"] == 2026
    assert list(s["fires"]) == ["a"]
    f = s["fires"]["a"]
    assert f["first_seen"] == NOW - 86400 and f["last_seen"] == NOW - 3600
    assert f["live"] == "a" and f["place"] == "near X, AB" and f["area_ha"] == 100


def test_the_same_fire_keeps_its_highest_values_and_widest_dates():
    s, _ = S.update_season(None, payload(ev(score=95, tier=3, frp=80.0, area=300)), NOW)
    later = NOW + 6 * 3600
    s, _ = S.update_season(
        s,
        payload(ev(t=later - 600, score=70, tier=2, frp=20.0, area=500, n_det=40), now=later),
        later,
    )
    f = s["fires"]["a"]
    assert (f["tier"], f["score"], f["frp"]) == (3, 95.0, 80.0)  # highest seen
    assert f["area_ha"] == 500 and f["n_det"] == 40  # an 8-day window understates: keep the max
    assert f["last_seen"] == later - 600


def test_a_fire_whose_id_changes_stays_one_season_fire():
    s, _ = S.update_season(None, payload(ev(id="old", first_seen=NOW - 7 * 86400)), NOW)
    later = NOW + 2 * 86400
    # its first detection left the 8-day window, so the live id is new; same place, still burning
    s, _ = S.update_season(
        s, payload(ev(id="new", lat=55.005, first_seen=NOW - 3600, t=later - 600), now=later), later
    )
    assert list(s["fires"]) == ["old"]
    f = s["fires"]["old"]
    assert (
        f["live"] == "new" and f["first_seen"] == NOW - 7 * 86400 and f["last_seen"] == later - 600
    )


def test_far_away_or_long_after_is_a_different_fire():
    s, _ = S.update_season(None, payload(ev(id="a")), NOW)
    s, _ = S.update_season(s, payload(ev(id="b", lat=55.2)), NOW)  # ~22 km away
    later = NOW + 5 * 86400
    s, _ = S.update_season(
        s, payload(ev(id="c", first_seen=later - 3600, t=later - 600), now=later), later
    )  # same spot, but four days after "a" was last seen
    assert sorted(s["fires"]) == ["a", "b", "c"]


def test_a_new_year_archives_the_finished_season():
    s, _ = S.update_season(None, payload(ev()), NOW)
    jan = ts("2027-01-01 00:15")
    s2, archived = S.update_season(s, payload(now=jan), jan)
    assert archived["year"] == 2026 and "a" in archived["fires"]
    assert s2["year"] == 2027 and s2["fires"] == {}


def test_published_season_is_compact_sorted_and_valid():
    s, _ = S.update_season(None, payload(ev(id="a", area=100), ev(id="b", lat=60.0, area=900)), NOW)
    out = S.season_payload(s, tracked_since=ts("2026-11-28 00:00"))
    jsonschema.validate(out, json.loads(S.SCHEMA_PATH.read_text()))
    assert out["year"] == 2026 and out["fires"]["id"] == ["b", "a"]  # largest first
    assert out["tracked_since"] == "2026-11-28T00:00:00Z"
    assert all(len(v) == 2 for v in out["fires"].values())


def test_official_records_are_kept():
    rec = {"fire_id": "MWF009", "name": None, "agency": "AB", "size_ha": 589552}
    s, _ = S.update_season(None, payload(ev(record=rec)), NOW)
    assert s["fires"]["a"]["record"]["fire_id"] == "MWF009"


def test_run_season_keeps_state_and_publishes_every_year(tmp_path):
    store, out = tmp_path / "store", tmp_path / "site"
    S.run_season(store, out, payload(ev()), NOW)
    jan = ts("2027-01-02 00:00")
    S.run_season(store, out, payload(ev(id="n", first_seen=jan - 3600, t=jan - 600), now=jan), jan)
    assert sorted(p.name for p in store.iterdir()) == ["season-2026.json", "season.json"]
    assert json.loads((out / "season" / "index.json").read_text()) == [
        {"year": 2027, "fires": 1},
        {"year": 2026, "fires": 1},
    ]
    y2026 = json.loads((out / "season" / "2026.json").read_text())
    assert y2026["fires"]["live"] == [None]  # finished season: no live links
    y2027 = json.loads((out / "season" / "2027.json").read_text())
    assert y2027["fires"]["live"] == ["n"] and y2027["tracked_since"] == "2027-01-01T00:00:00Z"
