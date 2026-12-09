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
    now: int = 0  # when the email was planned, for "2 h ago"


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
            out.setdefault(key, Email(to=p.email, user_id=p.user_id, kind=p.cadence, now=now))
            out[key].items.append((p, f))
    return list(out.values())


# ------------------------------------------------------------------ rendering
TIER_COLOR = {3: "#a02019", 2: "#dc452a", 1: "#e8962e"}  # brand: ember, flame, amber
INK, INK2, LINE, MIST, SAND = "#231b1a", "#5d5554", "#e4e0dc", "#f4f2ef", "#ffecc8"
FONT = "Manrope,'Segoe UI',Helvetica,Arial,sans-serif"
COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]


def _when(ts: int) -> str:
    return datetime.fromtimestamp(ts, UTC).strftime("%b %-d, %H:%M UTC")


def _ago(ts: int, now: int) -> str:
    if not now:
        return _when(ts)
    m = max(0, (now - ts) // 60)
    rel = f"{m} min ago" if m < 60 else f"{m // 60} h ago"
    return f"{rel} ({_when(ts)})"


def _bearing(lat1: float, lon1: float, lat2: float, lon2: float) -> str:
    p1, p2, dl = math.radians(lat1), math.radians(lat2), math.radians(lon2 - lon1)
    x = math.sin(dl) * math.cos(p2)
    y = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    deg = (math.degrees(math.atan2(x, y)) + 360) % 360
    return COMPASS[round(deg / 45) % 8]


def where_from(place: Place, fire: Fire) -> str:
    """'22 km N of Cabin' for a radius place; 'Inside Alberta' for a box."""
    if place.kind == "radius" and place.lat is not None and place.lon is not None:
        km = _km(place.lat, place.lon, fire.lat, fire.lon)
        if km < 1:
            return f"At {place.name}"
        return f"{km:.0f} km {_bearing(place.lat, place.lon, fire.lat, fire.lon)} of {place.name}"
    return f"Inside {place.name}"


# tinted badges: white text on the orange and amber brand colours fails WCAG contrast
TIER_TINT = {3: ("#f6dcd9", "#a02019"), 2: ("#fbe3dc", "#a8321c"), 1: ("#fcefd9", "#8a5414")}


def _badge(tier: int) -> str:
    bg, fg = TIER_TINT.get(tier, (MIST, INK2))
    dot = TIER_COLOR.get(tier, INK2)
    return (
        f'<span style="display:inline-block;padding:3px 9px;border-radius:999px;background:{bg};'
        f'color:{fg};font-size:12px;font-weight:700;letter-spacing:.2px">'
        f'<span style="color:{dot}">&#9679;</span> {TIER_LABEL.get(tier, "Fire")}</span>'
    )


def _fire_card(place: Place, f: Fire, site: str, now: int) -> str:
    link = f"{site}?fire={f.id}"
    label = html.escape(f.label or f"{f.lat:.2f}, {f.lon:.2f}")
    color = TIER_COLOR.get(f.tier, INK2)
    return f"""
<tr><td style="padding:0 0 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
    style="border:1px solid {LINE};border-left:4px solid {color};border-radius:10px;
    background:#ffffff">
    <tr><td style="padding:14px 16px;font-family:{FONT};color:{INK}">
      {_badge(f.tier)}
      <div style="font-size:17px;font-weight:800;margin:10px 0 2px">{label}</div>
      <div style="font-size:14px;color:{INK};margin:0 0 8px">
        {html.escape(where_from(place, f))}</div>
      <div style="font-size:13px;color:{INK2};line-height:1.5">
        Confidence score {f.score:.0f} of 100<br>First seen {html.escape(_ago(f.first_seen, now))}
      </div>
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:12px"><tr>
        <td style="border-radius:8px;background:{INK}">
          <a href="{link}" style="display:inline-block;padding:9px 16px;font-family:{FONT};
            font-size:14px;font-weight:700;color:#ffffff;text-decoration:none">View on map</a>
        </td></tr></table>
    </td></tr>
  </table>
</td></tr>"""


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
    headline = f"{n} new fire{'s' if n != 1 else ''} near {where}"
    ordered = {pid: sorted(fs, key=lambda f: (-f.tier, -f.score)) for pid, fs in by_place.items()}
    top_place, top = next((places[pid], fs[0]) for pid, fs in ordered.items())
    preheader = f"{TIER_LABEL.get(top.tier, 'Fire')}, {where_from(top_place, top)}"

    text = [headline, ""]
    sections = []
    for pid, fs in ordered.items():
        p = places[pid]
        unsub = f"{site}?unsubscribe={p.unsub_token}"
        if len(places) > 1:
            sections.append(
                f'<tr><td style="padding:8px 0 10px;font-family:{FONT};font-size:13px;'
                f'font-weight:700;color:{INK2}">{html.escape(p.name)}</td></tr>'
            )
        text.append(p.name)
        for f in fs:
            sections.append(_fire_card(p, f, site, email.now))
            text += [
                f"- {TIER_LABEL.get(f.tier, 'Fire')}: {f.label or f'{f.lat:.2f}, {f.lon:.2f}'}",
                f"  {where_from(p, f)}. Score {f.score:.0f} of 100. "
                f"First seen {_ago(f.first_seen, email.now)}.",
                f"  View on map: {site}?fire={f.id}",
            ]
        text += [f"Stop alerts for {p.name}: {unsub}", ""]

    unsubs = " ".join(
        f'<a href="{site}?unsubscribe={p.unsub_token}" style="color:{INK2}">'
        f"Stop alerts for {html.escape(p.name)}</a><br>"
        for p in places.values()
    )
    footer = (
        "FireWatch is a monitoring aid, not an emergency service. "
        "In an emergency, follow your provincial wildfire agency."
    )
    text.append(footer)
    kind = "Daily digest" if email.kind == "daily" else "Wildfire alert"
    body = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light"><title>{html.escape(subject)}</title></head>
<body style="margin:0;padding:0;background:{MIST}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">{html.escape(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{MIST}">
<tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
    <tr><td style="background:#a02019;border-radius:12px 12px 0 0;padding:16px 20px;
      font-family:{FONT}">
      <span style="font-size:18px;font-weight:800;color:{SAND}">FireWatch</span>
      <span style="font-size:13px;color:{SAND};opacity:.85;padding-left:8px">{kind}</span>
    </td></tr>
    <tr><td style="background:#ffffff;padding:22px 20px 8px;font-family:{FONT};color:{INK}">
      <div style="font-size:22px;font-weight:800;line-height:1.25">{html.escape(headline)}</div>
      <div style="font-size:14px;color:{INK2};margin:6px 0 18px">
        Seen by NASA satellites and checked by FireWatch.</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        {"".join(sections)}
      </table>
    </td></tr>
    <tr><td style="background:#ffffff;border-radius:0 0 12px 12px;padding:6px 20px 20px;
      font-family:{FONT};font-size:12px;line-height:1.6;color:{INK2}">
      <div style="border-top:1px solid {LINE};padding-top:14px">
        You're getting this because you saved {"these places" if len(places) > 1 else "this place"}
        on <a href="{site}" style="color:{INK2}">FireWatch</a>.<br>{unsubs}
        <p style="margin:10px 0 0">{footer}</p>
      </div>
    </td></tr>
  </table>
</td></tr></table>
</body></html>"""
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
