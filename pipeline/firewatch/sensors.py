"""NASA FIRMS products FireWatch reads, and how detections from them are matched."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Sensor:
    id: str
    family: str
    label: str
    max_days: int  # largest day_range the FIRMS area API accepts for this product
    scored: bool  # contributes to validated events (GOES is raw-layer only in v1, SPEC 12 Q4)


SENSORS: dict[str, Sensor] = {
    s.id: s
    for s in (
        Sensor("VIIRS_NOAA20_NRT", "viirs", "VIIRS NOAA-20", 5, True),
        Sensor("VIIRS_NOAA21_NRT", "viirs", "VIIRS NOAA-21", 5, True),
        Sensor("VIIRS_SNPP_NRT", "viirs", "VIIRS S-NPP", 5, True),
        Sensor("MODIS_NRT", "modis", "MODIS Terra/Aqua", 5, True),
        Sensor("LANDSAT_NRT", "landsat", "Landsat 8/9", 5, True),
        Sensor("GOES_NRT", "goes", "GOES-East/West", 2, False),
    )
}
SENSOR_IDS: list[str] = list(SENSORS)
SCORED_FAMILIES = ("viirs", "modis", "landsat")

# Per-family match window (km, minutes), from the original FireWatch design.
FAMILY_THRESHOLDS: dict[str, tuple[float, int]] = {
    "viirs": (5.0, 360),
    "modis": (3.0, 180),
    "landsat": (1.0, 4320),
    "goes": (10.0, 15),
}


# A fire burning for days is seen at nearly the same spot on consecutive days, but the gap
# between the evening and next-morning passes exceeds the 6 h window above. This extra
# VIIRS-to-VIIRS link keeps such a fire one event (scoring still uses only its latest 24 h).
CONTINUITY_LINK: tuple[float, int] = (1.5, 36 * 60)


def pair_threshold(a: str, b: str) -> tuple[float, int]:
    """Window for linking a detection of family `a` with one of family `b`.

    The original design matched secondaries to a VIIRS primary using the secondary
    sensor's window (MODIS 3 km/3 h, Landsat 1 km/72 h). Generalised: use the window of
    whichever family has the tighter distance, i.e. the finer-resolution instrument.
    """
    fa, fb = FAMILY_THRESHOLDS[a], FAMILY_THRESHOLDS[b]
    return fa if fa[0] <= fb[0] else fb
