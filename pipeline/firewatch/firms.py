"""NASA FIRMS area-API client.

Config errors (bad key, rejected day range) fail the run: they mean the API changed or
the secret is wrong, and must be noticed (the old system silently broke when FIRMS
lowered the day-range cap from 10 to 5, AUDIT L1). Transient errors are retried, and a
sensor that stays down is reported as such while the other sensors continue.
"""

from __future__ import annotations

import io
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field

import pandas as pd
import requests

from .detections import from_firms_frame
from .sensors import SENSORS

BASE_URL = "https://firms.modaps.eosdis.nasa.gov/api/area/csv"


class FirmsError(Exception):
    pass


class FirmsConfigError(FirmsError):
    """The request can never succeed as configured (bad key, invalid day range...)."""


class FirmsRequestError(FirmsError):
    """Transient failure that survived all retries."""


@dataclass
class SensorResult:
    sensor: str
    status: str  # ok | empty | down
    rows: int = 0
    error: str | None = None
    frame: pd.DataFrame = field(default=None, repr=False)


class FirmsClient:
    def __init__(
        self,
        key: str,
        session: requests.Session | None = None,
        base_url: str = BASE_URL,
        retries: int = 3,
        backoff: float = 2.0,
        timeout: float = 60.0,
        sleep: Callable[[float], None] = time.sleep,
    ):
        if not key:
            raise FirmsConfigError("FIRMS key is empty")
        self._key = key
        self.session = session or requests.Session()
        self.base_url = base_url.rstrip("/")
        self.retries = max(1, retries)
        self.backoff = backoff
        self.timeout = timeout
        self.sleep = sleep

    def url(self, sensor: str, bbox: Iterable[float], days: int) -> str:
        days = min(max(int(days), 1), SENSORS[sensor].max_days)
        box = ",".join(f"{v:g}" for v in bbox)
        return f"{self.base_url}/{self._key}/{sensor}/{box}/{days}"

    def _redact(self, text: str) -> str:
        return text.replace(self._key, "***")

    def fetch(self, sensor: str, bbox: Iterable[float], days: int) -> pd.DataFrame:
        url = self.url(sensor, bbox, days)
        last = ""
        for attempt in range(self.retries):
            if attempt:
                self.sleep(self.backoff * 2 ** (attempt - 1))
            try:
                resp = self.session.get(url, timeout=self.timeout)
            except requests.RequestException as exc:
                last = f"{type(exc).__name__}"
                continue
            body = resp.text or ""
            head = body.lstrip()[:200].lower()
            if head.startswith("invalid") or "invalid map_key" in head:
                raise FirmsConfigError(f"{sensor}: {self._redact(body.strip()[:200])}")
            if resp.status_code >= 500 or resp.status_code == 429:
                last = f"HTTP {resp.status_code}"
                continue
            if resp.status_code >= 400:
                raise FirmsConfigError(
                    f"{sensor}: HTTP {resp.status_code} {self._redact(body.strip()[:200])}"
                )
            if not head.startswith("latitude"):
                last = f"unexpected response: {self._redact(body.strip()[:80])!r}"
                continue
            raw = pd.read_csv(io.StringIO(body), dtype=str)
            return from_firms_frame(raw, sensor)
        raise FirmsRequestError(f"{sensor}: failed after {self.retries} attempts ({last})")


def fetch_all(client: FirmsClient, bbox, sensors: Iterable[str], days: int) -> list[SensorResult]:
    results = []
    for sensor in sensors:
        try:
            df = client.fetch(sensor, bbox, days)
        except FirmsRequestError as exc:
            results.append(SensorResult(sensor, "down", 0, str(exc)))
            continue
        results.append(SensorResult(sensor, "ok" if len(df) else "empty", len(df), None, df))
    return results
