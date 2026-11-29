"""Email alerts for saved places (docs/M1_DESIGN.md).

After each scoring run: read saved places from Supabase (service role), match them to new
fires, send one email per user through Resend, and log each (place, fire) pair so it is
never sent twice. Every number in an email comes from the scored payload.
"""

from __future__ import annotations

import html
import math
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import UTC, datetime

import requests

RESEND_URL = "https://api.resend.com/emails"
WINDOW_S = 24 * 3600  # only fires first seen in the last day alert (no floods)
DIGEST_HOUR_UTC = 14  # first run after 14:00 UTC sends the daily digest (morning in Canada)
DEFAULT_CAP = 80  # Resend free tier: 100 emails/day; leave room for sign-in codes
TIER_LABEL = {3: "Confirmed fire", 2: "Active alert", 1: "Potential anomaly"}
TIMEOUT = 20


class SendError(RuntimeError):
    pass


@dataclass(frozen=True)
class Place:
    id: str
    user_id: str
    email: str
    name: str
    kind: str  # "bbox" | "radius"
    bbox: tuple[float, float, float, float] | None  # west, south, east, north
    lat: float | None
    lon: float | None
    radius_km: float | None
    tiers: frozenset[int] | set[int]
    cadence: str  # "instant" | "daily"
    unsub_token: str
    created_at: int  # epoch seconds

    @classmethod
    def from_row(cls, r: dict) -> Place:
        created = datetime.fromisoformat(str(r["created_at"]).replace("Z", "+00:00"))
        return cls(
            id=str(r["id"]),
            user_id=str(r["user_id"]),
            email=str(r["email"]),
            name=str(r["name"]),
            kind=str(r["kind"]),
            bbox=tuple(float(v) for v in r["bbox"]) if r.get("bbox") else None,
            lat=float(r["lat"]) if r.get("lat") is not None else None,
            lon=float(r["lon"]) if r.get("lon") is not None else None,
            radius_km=float(r["radius_km"]) if r.get("radius_km") is not None else None,
            tiers=frozenset(int(t) for t in r["tiers"]),
            cadence=str(r["cadence"]),
            unsub_token=str(r["unsub_token"]),
            created_at=int(created.timestamp()),
        )


@dataclass(frozen=True)
class Fire:
    id: str
    lat: float
    lon: float
    first_seen: int
    t: int
    tier: int
    score: float
    label: str | None
    persistent: bool


@dataclass
class Email:
    to: str
    user_id: str
    kind: str  # "instant" | "daily"
    items: list[tuple[Place, Fire]] = field(default_factory=list)


def fires_from_payload(payload: dict) -> list[Fire]:
    e, t0 = payload["events"], int(payload["t0"])
    return [
        Fire(
            id=e["id"][i],
            lat=float(e["lat"][i]),
            lon=float(e["lon"][i]),
            first_seen=t0 + int(e["first_seen"][i]) * 60,
            t=t0 + int(e["t"][i]) * 60,
            tier=int(e["tier"][i]),
            score=float(e["score"][i]),
            label=e["place"][i],
            persistent=bool(e["persistent"][i]),
        )
        for i in range(len(e["id"]))
    ]


def _km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = (
        math.sin((p2 - p1) / 2) ** 2
        + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    )
    return 2 * 6371.0 * math.asin(math.sqrt(a))


def _inside(place: Place, fire: Fire) -> bool:
    if place.kind == "bbox" and place.bbox:
        w, s, e, n = place.bbox
        return s <= fire.lat <= n and w <= fire.lon <= e
    if place.kind == "radius" and None not in (place.lat, place.lon, place.radius_km):
        return _km(place.lat, place.lon, fire.lat, fire.lon) <= place.radius_km
    return False


def matches(place: Place, fire: Fire, now: int) -> bool:
    return (
        not fire.persistent
        and fire.tier in place.tiers
        and now - fire.first_seen <= WINDOW_S
        and fire.first_seen >= place.created_at
        and _inside(place, fire)
    )


def _day(now: int) -> str:
    return datetime.fromtimestamp(now, UTC).strftime("%Y-%m-%d")


def plan(
    places: Iterable[Place],
    fires: Iterable[Fire],
    sent: set[tuple[str, str]],
    now: int,
    digested: set[str],
) -> list[Email]:
    """Group new (place, fire) matches into at most one instant and one daily email per user."""
    fires = list(fires)
    digest_due = datetime.fromtimestamp(now, UTC).hour >= DIGEST_HOUR_UTC
    out: dict[tuple[str, str], Email] = {}
    for p in places:
        if p.cadence == "daily" and (not digest_due or p.user_id in digested):
            continue
        for f in fires:
            if (p.id, f.id) in sent or not matches(p, f, now):
                continue
            key = (p.user_id, p.cadence)
            out.setdefault(key, Email(to=p.email, user_id=p.user_id, kind=p.cadence))
            out[key].items.append((p, f))
    return list(out.values())


# ------------------------------------------------------------------ rendering
def _when(ts: int) -> str:
    return datetime.fromtimestamp(ts, UTC).strftime("%b %-d, %H:%M UTC")


def render(email: Email, site: str) -> dict:
    site = site if site.endswith("/") else site + "/"
    places: dict[str, Place] = {}
    by_place: dict[str, list[Fire]] = {}
    for p, f in email.items:
        places[p.id] = p
        by_place.setdefault(p.id, []).append(f)
    n = len({f.id for _, f in email.items})
    where = next(iter(places.values())).name if len(places) == 1 else "your places"
    prefix = "FireWatch daily" if email.kind == "daily" else "FireWatch"
    subject = f"{prefix}: {n} new fire{'s' if n != 1 else ''} near {where}"

    text, rows = [subject, ""], []
    for pid, fs in by_place.items():
        p = places[pid]
        text.append(f"{p.name}")
        rows.append(
            f'<h2 style="font-size:16px;margin:20px 0 8px">{html.escape(p.name)}</h2>'
            '<table style="border-collapse:collapse;width:100%">'
        )
        for f in sorted(fs, key=lambda f: (-f.tier, -f.score)):
            link = f"{site}?fire={f.id}"
            label = f.label or f"{f.lat:.2f}, {f.lon:.2f}"
            tier = TIER_LABEL.get(f.tier, "Fire")
            text.append(
                f"- {tier} (score {f.score:.0f}), {label}. First seen {_when(f.first_seen)}. {link}"
            )
            rows.append(
                '<tr><td style="padding:8px 0;border-top:1px solid #e4e0dc">'
                f'<strong style="color:#a02019">{tier}</strong> · score {f.score:.0f}<br>'
                f"{html.escape(label)}<br>"
                f'<span style="color:#5d5554">First seen {_when(f.first_seen)}</span><br>'
                f'<a href="{link}" style="color:#a02019">Open on the map</a></td></tr>'
            )
        rows.append("</table>")
        unsub = f"{site}?unsubscribe={p.unsub_token}"
        text.append(f"Stop alerts for {p.name}: {unsub}")
        text.append("")
        rows.append(
            f'<p style="font-size:12px;color:#5d5554">'
            f'<a href="{unsub}" style="color:#5d5554">Stop alerts for {html.escape(p.name)}</a></p>'
        )

    footer = (
        "FireWatch is a monitoring aid, not an emergency service. "
        "In an emergency, follow your provincial wildfire agency."
    )
    text.append(footer)
    body = (
        '<div style="font-family:Manrope,Arial,sans-serif;color:#231b1a;max-width:560px">'
        f'<h1 style="font-size:20px;margin:0 0 4px">{html.escape(subject)}</h1>'
        + "".join(rows)
        + f'<p style="font-size:12px;color:#5d5554;margin-top:24px">{footer}</p></div>'
    )
    first = next(iter(places.values()))
    return {
        "to": email.to,
        "subject": subject,
        "html": body,
        "text": "\n".join(text),
        "headers": {"List-Unsubscribe": f"<{site}?unsubscribe={first.unsub_token}>"},
    }


# ------------------------------------------------------------------ services
class SupabaseStore:
    """Saved places and the send log, through PostgREST with the service-role key."""

    def __init__(self, url: str, service_key: str, session: requests.Session | None = None):
        self.url = url.rstrip("/")
        self.http = session or requests.Session()
        self.headers = {
            "apikey": service_key,
            "Authorization": f"Bearer {service_key}",
            "Content-Type": "application/json",
        }

    def _check(self, resp: requests.Response, what: str) -> requests.Response:
        if resp.status_code >= 400:
            raise RuntimeError(f"Supabase {what}: HTTP {resp.status_code} {resp.text[:200]}")
        return resp

    def targets(self) -> list[dict]:
        r = self.http.post(
            f"{self.url}/rest/v1/rpc/alert_targets", headers=self.headers, json={}, timeout=TIMEOUT
        )
        return self._check(r, "alert_targets").json()

    def sent_pairs(self, event_ids: list[str]) -> set[tuple[str, str]]:
        if not event_ids:
            return set()
        ids = ",".join(f'"{i}"' for i in event_ids)
        r = self.http.get(
            f"{self.url}/rest/v1/alert_sends",
            headers=self.headers,
            params={"select": "place_id,event_id", "event_id": f"in.({ids})"},
            timeout=TIMEOUT,
        )
        return {(row["place_id"], row["event_id"]) for row in self._check(r, "alert_sends").json()}

    def digested(self, day: str) -> set[str]:
        r = self.http.get(
            f"{self.url}/rest/v1/digest_days",
            headers=self.headers,
            params={"select": "user_id", "day": f"eq.{day}"},
            timeout=TIMEOUT,
        )
        return {row["user_id"] for row in self._check(r, "digest_days").json()}

    def record(self, email: Email) -> None:
        rows = [{"place_id": p.id, "user_id": p.user_id, "event_id": f.id} for p, f in email.items]
        headers = {**self.headers, "Prefer": "resolution=ignore-duplicates,return=minimal"}
        r = self.http.post(
            f"{self.url}/rest/v1/alert_sends", headers=headers, json=rows, timeout=TIMEOUT
        )
        self._check(r, "record sends")

    def record_digest(self, user_id: str, day: str) -> None:
        headers = {**self.headers, "Prefer": "resolution=ignore-duplicates,return=minimal"}
        r = self.http.post(
            f"{self.url}/rest/v1/digest_days",
            headers=headers,
            json=[{"user_id": user_id, "day": day}],
            timeout=TIMEOUT,
        )
        self._check(r, "record digest")


class ResendMailer:
    def __init__(self, api_key: str, sender: str, session: requests.Session | None = None):
        self._key = api_key
        self.sender = sender
        self.http = session or requests.Session()

    def send(self, msg: dict) -> None:
        try:
            r = self.http.post(
                RESEND_URL,
                headers={"Authorization": f"Bearer {self._key}"},
                json={
                    "from": self.sender,
                    "to": [msg["to"]],
                    "subject": msg["subject"],
                    "html": msg["html"],
                    "text": msg["text"],
                    "headers": msg.get("headers", {}),
                },
                timeout=TIMEOUT,
            )
        except requests.RequestException as exc:
            raise SendError(f"Resend: {type(exc).__name__}") from None
        if r.status_code >= 400:
            raise SendError(
                f"Resend: HTTP {r.status_code} {r.text[:200].replace(self._key, '***')}"
            )


def run_alerts(
    fires: list[Fire],
    store,
    mailer,
    now: int,
    site: str,
    allowlist: set[str] | None = None,
    dry_run: bool = False,
    cap: int = DEFAULT_CAP,
) -> dict:
    summary = {"emails": 0, "fires": 0, "skipped": 0, "dry_run": dry_run}
    rows = store.targets()
    if not rows:
        return summary
    places = [Place.from_row(r) for r in rows]
    recent = [f.id for f in fires if now - f.first_seen <= WINDOW_S and not f.persistent]
    sent = store.sent_pairs(recent)
    day = _day(now)
    digested = store.digested(day) if any(p.cadence == "daily" for p in places) else set()
    allow = {a.strip().lower() for a in allowlist} if allowlist else None
    delivered: set[str] = set()

    for email in plan(places, fires, sent, now, digested):
        if allow is not None and email.to.lower() not in allow:
            summary["skipped"] += 1
            continue
        if summary["emails"] >= cap:
            summary["skipped"] += 1
            continue
        msg = render(email, site)
        if dry_run:
            print(f"dry run: would send '{msg['subject']}' ({len(email.items)} items)")
        else:
            try:
                mailer.send(msg)
            except SendError as exc:
                print(f"warning: alert email not sent ({exc})")
                summary["skipped"] += 1
                continue
            store.record(email)
            if email.kind == "daily":
                store.record_digest(email.user_id, day)
        summary["emails"] += 1
        delivered.update(f.id for _, f in email.items)
    summary["fires"] = len(delivered)
    return summary
