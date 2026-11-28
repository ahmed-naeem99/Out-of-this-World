"""Map FIRMS confidence values onto FireWatch's 0.2 / 0.7 / 1.0 input scale.

Exact token matching only. The previous code used substring tests, so 'nominal'
(which contains an 'l') was scored as low (AUDIT C1).
"""

from __future__ import annotations

import math

HIGH, NOMINAL, LOW = 1.0, 0.7, 0.2

_TOKENS = {
    "h": HIGH,
    "high": HIGH,
    "n": NOMINAL,
    "nominal": NOMINAL,
    "m": NOMINAL,
    "medium": NOMINAL,
    "l": LOW,
    "low": LOW,
}


def _parse(value) -> float | None:
    if value is None:
        return None
    if isinstance(value, float) and math.isnan(value):
        return None
    text = str(value).strip().lower()
    if text in _TOKENS:
        return _TOKENS[text]
    try:
        number = float(text)
    except ValueError:
        return None
    if math.isnan(number) or number < 0 or number > 100:
        return None
    if number >= 85:
        return HIGH
    if number >= 60:
        return NOMINAL
    return LOW


def normalize(value) -> float:
    parsed = _parse(value)
    return LOW if parsed is None else parsed


def is_recognized(value) -> bool:
    return _parse(value) is not None
