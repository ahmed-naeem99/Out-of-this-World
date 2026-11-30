"""M1: matching saved places to new fires, and sending alert emails (docs/M1_DESIGN.md)."""

import json

import pytest
import responses

from firewatch import alerts as A
from tests.conftest import ts

NOW = ts("2026-07-10 15:00")
URL = "https://abc.supabase.co"
SITE = "https://example.test/firewatch/"


def place(**kw):
    base = dict(
        id="p1",
        user_id="u1",
        email="ahmed@example.test",
        name="Cabin",
        kind="radius",
        bbox=None,
        lat=55.0,
        lon=-115.0,
        radius_km=50.0,
        tiers={3, 2},
        cadence="instant",
        unsub_token="tok-1",
        created_at=NOW - 7 * 86400,
    )
    base.update(kw)
    return A.Place(**base)


def fire(**kw):
    base = dict(
        id="f1",
        lat=55.2,
        lon=-115.1,
        first_seen=NOW - 3600,
        t=NOW - 1800,
        tier=3,
        score=92.0,
        label="12 km N of Slave Lake, AB",
        persistent=False,
    )
    base.update(kw)
    return A.Fire(**base)


# ------------------------------------------------------------------ matching
def test_radius_place_matches_a_nearby_new_fire():
    assert A.matches(place(), fire(), NOW)


def test_radius_excludes_fires_beyond_it():
    assert not A.matches(place(radius_km=10), fire(lat=55.5), NOW)  # ~55 km away


def test_bbox_place_uses_its_box():
    p = place(kind="bbox", bbox=(-120.0, 49.0, -110.0, 60.0), lat=None, lon=None, radius_km=None)
    assert A.matches(p, fire(), NOW)
    assert not A.matches(p, fire(lon=-100.0), NOW)


def test_only_chosen_tiers_alert():
    assert not A.matches(place(tiers={3}), fire(tier=2), NOW)
    assert A.matches(place(tiers={3, 2, 1}), fire(tier=1), NOW)


def test_heat_sources_never_alert():
    assert not A.matches(place(), fire(persistent=True), NOW)


def test_no_flood_from_old_fires_or_fires_before_the_place_existed():
    assert not A.matches(place(), fire(first_seen=NOW - 30 * 3600), NOW)  # older than 24 h
    assert not A.matches(place(created_at=NOW - 600), fire(first_seen=NOW - 3600), NOW)


def test_fires_are_read_from_the_columnar_payload():
    payload = {
        "t0": NOW - 8 * 86400,
        "events": {
            "id": ["a", "b"],
            "lat": [55.0, 60.0],
            "lon": [-115.0, -120.0],
            "t": [11000, 11100],
            "first_seen": [10900, 11000],
            "score": [90.0, 45.0],
            "tier": [3, 1],
            "n_det": [5, 1],
            "fam": [1, 1],
            "persistent": [0, 1],
            "frp": [10.0, None],
            "place": ["near A", None],
        },
    }
    fires = A.fires_from_payload(payload)
    assert [f.id for f in fires] == ["a", "b"]
    assert fires[0].first_seen == NOW - 8 * 86400 + 10900 * 60
    assert fires[1].persistent is True and fires[1].label is None


# ------------------------------------------------------------------ planning
def test_instant_alerts_batch_per_user_and_skip_what_was_sent():
    places = [place(), place(id="p2", name="Lake", unsub_token="tok-2")]
    fires = [fire(), fire(id="f2", lat=55.1)]
    emails = A.plan(places, fires, sent={("p1", "f1")}, now=NOW, digested=set())
    assert len(emails) == 1
    e = emails[0]
    assert e.to == "ahmed@example.test" and e.kind == "instant"
    assert sorted((p.id, f.id) for p, f in e.items) == [("p1", "f2"), ("p2", "f1"), ("p2", "f2")]


def test_daily_digest_waits_for_the_morning_run_and_sends_once_a_day():
    daily = [place(cadence="daily")]
    early = ts("2026-07-10 09:00")
    assert A.plan(daily, [fire(first_seen=early - 3600)], set(), early, set()) == []
    emails = A.plan(daily, [fire()], set(), NOW, digested=set())
    assert len(emails) == 1 and emails[0].kind == "daily"
    assert A.plan(daily, [fire()], set(), NOW, digested={"u1"}) == []


def test_nothing_new_means_no_email():
    assert A.plan([place()], [fire(tier=1)], set(), NOW, set()) == []


# ------------------------------------------------------------------ rendering
def test_email_links_to_each_fire_and_offers_unsubscribe():
    e = A.plan([place()], [fire()], set(), NOW, set())[0]
    msg = A.render(e, SITE)
    assert msg["subject"] == "FireWatch: 1 new fire near Cabin"
    assert f"{SITE}?fire=f1" in msg["html"] and f"{SITE}?fire=f1" in msg["text"]
    assert f"{SITE}?unsubscribe=tok-1" in msg["html"]
    assert msg["headers"]["List-Unsubscribe"] == f"<{SITE}?unsubscribe=tok-1>"
    assert "Confirmed fire" in msg["text"] and "12 km N of Slave Lake, AB" in msg["text"]


def test_email_escapes_html_in_place_names():
    e = A.plan([place(name="<b>Cabin</b>")], [fire()], set(), NOW, set())[0]
    assert "<b>Cabin</b>" not in A.render(e, SITE)["html"]


def test_subject_counts_fires_across_places():
    places = [place(), place(id="p2", name="Lake", unsub_token="tok-2")]
    e = A.plan(places, [fire(), fire(id="f2")], set(), NOW, set())[0]
    assert A.render(e, SITE)["subject"] == "FireWatch: 2 new fires near your places"


# ------------------------------------------------------------------ running
def _store(rsps, targets, sent=(), digested=()):
    rsps.post(f"{URL}/rest/v1/rpc/alert_targets", json=targets)
    rsps.get(f"{URL}/rest/v1/alert_sends", json=[{"place_id": p, "event_id": e} for p, e in sent])
    rsps.get(f"{URL}/rest/v1/digest_days", json=[{"user_id": u} for u in digested])
    rsps.post(f"{URL}/rest/v1/alert_sends", status=201)
    rsps.post(f"{URL}/rest/v1/digest_days", status=201)


TARGET = {
    "id": "p1",
    "user_id": "u1",
    "email": "ahmed@example.test",
    "name": "Cabin",
    "kind": "radius",
    "bbox": None,
    "lat": 55.0,
    "lon": -115.0,
    "radius_km": 50,
    "tiers": [3, 2],
    "cadence": "instant",
    "unsub_token": "tok-1",
    "created_at": "2026-07-01T00:00:00+00:00",
}


@responses.activate
def test_run_sends_and_records_so_the_next_run_stays_quiet():
    _store(responses, [TARGET])
    responses.post(A.RESEND_URL, json={"id": "m1"})
    store = A.SupabaseStore(URL, "service-key")
    mailer = A.ResendMailer("re-key", sender="FireWatch <onboarding@resend.dev>")
    out = A.run_alerts([fire()], store, mailer, NOW, SITE)
    assert out == {"emails": 1, "fires": 1, "skipped": 0, "dry_run": False}
    sent = [c for c in responses.calls if c.request.url == A.RESEND_URL]
    body = json.loads(sent[0].request.body)
    assert body["to"] == ["ahmed@example.test"] and body["from"].startswith("FireWatch")
    assert sent[0].request.headers["Authorization"] == "Bearer re-key"
    log = [
        c for c in responses.calls if c.request.method == "POST" and "alert_sends" in c.request.url
    ]
    assert json.loads(log[0].request.body) == [
        {"place_id": "p1", "user_id": "u1", "event_id": "f1"}
    ]
    rpc = responses.calls[0].request
    assert (
        rpc.headers["apikey"] == "service-key"
        and rpc.headers["Authorization"] == "Bearer service-key"
    )


@responses.activate
def test_allowlist_holds_back_everyone_else_without_logging_them():
    _store(responses, [TARGET, {**TARGET, "id": "p9", "user_id": "u9", "email": "x@example.test"}])
    responses.post(A.RESEND_URL, json={"id": "m1"})
    out = A.run_alerts(
        [fire()],
        A.SupabaseStore(URL, "k"),
        A.ResendMailer("r", sender="s"),
        NOW,
        SITE,
        allowlist={"ahmed@example.test"},
    )
    assert out["emails"] == 1 and out["skipped"] == 1
    to = [
        json.loads(c.request.body)["to"] for c in responses.calls if c.request.url == A.RESEND_URL
    ]
    assert to == [["ahmed@example.test"]]


@responses.activate
def test_dry_run_sends_and_records_nothing():
    _store(responses, [TARGET])
    out = A.run_alerts(
        [fire()],
        A.SupabaseStore(URL, "k"),
        A.ResendMailer("r", sender="s"),
        NOW,
        SITE,
        dry_run=True,
    )
    assert out["emails"] == 1 and out["dry_run"] is True
    assert not [c for c in responses.calls if c.request.url == A.RESEND_URL]
    assert not [
        c for c in responses.calls if c.request.method == "POST" and "alert_sends" in c.request.url
    ]


@responses.activate
def test_daily_cap_protects_the_free_tier():
    users = [
        {**TARGET, "id": f"p{i}", "user_id": f"u{i}", "email": f"u{i}@x.test"} for i in range(5)
    ]
    _store(responses, users)
    responses.post(A.RESEND_URL, json={"id": "m"})
    out = A.run_alerts(
        [fire()], A.SupabaseStore(URL, "k"), A.ResendMailer("r", sender="s"), NOW, SITE, cap=3
    )
    assert out["emails"] == 3 and out["skipped"] == 2


@responses.activate
def test_a_failed_send_is_not_logged_and_does_not_stop_the_others():
    _store(responses, [TARGET, {**TARGET, "id": "p2", "user_id": "u2", "email": "b@x.test"}])
    responses.post(A.RESEND_URL, status=500)
    responses.post(A.RESEND_URL, json={"id": "m"})
    out = A.run_alerts(
        [fire()], A.SupabaseStore(URL, "k"), A.ResendMailer("r", sender="s"), NOW, SITE
    )
    assert out["emails"] == 1 and out["skipped"] == 1
    logs = [
        c for c in responses.calls if c.request.method == "POST" and "alert_sends" in c.request.url
    ]
    assert len(logs) == 1


def test_no_targets_means_no_mail_calls():
    class Store:
        def targets(self):
            return []

    class Mailer:
        def send(self, msg):  # pragma: no cover - must not be called
            raise AssertionError("no mail expected")

    assert A.run_alerts([fire()], Store(), Mailer(), NOW, SITE)["emails"] == 0


def test_mailer_never_puts_its_key_in_errors():
    with responses.RequestsMock() as rsps:
        rsps.post(A.RESEND_URL, status=401, body="bad key re-secret")
        with pytest.raises(A.SendError) as err:
            A.ResendMailer("re-secret", sender="s").send(
                {"to": "a", "subject": "x", "html": "", "text": ""}
            )
        assert "re-secret" not in str(err.value)


def test_cli_skips_quietly_when_not_configured(monkeypatch, tmp_path, capsys):
    from firewatch.cli import main

    for k in ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "RESEND_API_KEY"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.chdir(tmp_path)  # no .env here
    assert main(["alerts", "--payload", "missing.json"]) == 0
    assert "not configured" in capsys.readouterr().out


# ------------------------------------------------------------------ email design
def test_email_says_how_far_and_which_way_the_fire_is_from_a_radius_place():
    e = A.plan([place()], [fire(lat=55.2, lon=-115.0)], set(), NOW, set())[0]
    msg = A.render(e, SITE)
    assert "22 km N of Cabin" in msg["text"] and "22 km N of Cabin" in msg["html"]


def test_box_places_name_the_area_instead_of_a_distance():
    p = place(kind="bbox", bbox=(-120.0, 49.0, -110.0, 60.0), lat=None, lon=None, radius_km=None)
    msg = A.render(A.plan([p], [fire()], set(), NOW, set())[0], SITE)
    assert "Inside Cabin" in msg["text"]


def test_email_has_a_preheader_brand_header_and_tier_badges():
    msg = A.render(
        A.plan([place()], [fire(), fire(id="f2", tier=2, score=70)], set(), NOW, set())[0], SITE
    )
    html = msg["html"]
    assert html.startswith("<!DOCTYPE html>")
    assert "Confirmed fire" in html and "Active alert" in html
    assert "#a02019" in html and "#dc452a" in html  # tier colours from the brand
    assert "View on map" in html
    assert 'style="display:none' in html  # preheader shown in inbox previews
    assert "1 h ago" in msg["text"]
