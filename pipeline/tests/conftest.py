from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

import pandas as pd
import pytest

from firewatch.detections import COLUMNS
from firewatch.sensors import SENSORS

FIXTURES = Path(__file__).parent / "fixtures"
REPO = Path(__file__).resolve().parents[2]

KM_PER_DEG_LAT = 110.57


def ts(text: str) -> int:
    """'2025-08-15 14:30' (UTC) -> epoch seconds."""
    return int(datetime.strptime(text, "%Y-%m-%d %H:%M").replace(tzinfo=UTC).timestamp())


def det(sensor, lat, lon, when, conf="n", frp=5.0):
    """One normalised detection row, as firewatch.detections produces them."""
    from firewatch.confidence import normalize

    t = ts(when) if isinstance(when, str) else int(when)
    return {
        "sensor": sensor,
        "family": SENSORS[sensor].family,
        "lat": float(lat),
        "lon": float(lon),
        "t": t,
        "conf_raw": str(conf),
        "conf": normalize(conf),
        "frp": float(frp),
        "scan": 0.375,
        "track": 0.375,
    }


def frame(*rows) -> pd.DataFrame:
    df = pd.DataFrame(list(rows), columns=COLUMNS)
    return df.astype(
        {
            "lat": float,
            "lon": float,
            "t": "int64",
            "conf": float,
            "frp": float,
            "scan": float,
            "track": float,
        }
    )


def north_km(lat, km):
    return lat + km / KM_PER_DEG_LAT


@pytest.fixture
def fixtures_dir():
    return FIXTURES
