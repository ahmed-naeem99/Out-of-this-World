import pandas as pd
import pytest

from firewatch.places import Places, bearing_label

PLACES = pd.DataFrame(
    {
        "name": ["Fort Chipewyan", "Fort McMurray", "Tiny"],
        "admin": ["AB", "AB", "AB"],
        "lat": [58.7222, 56.7268, 56.0],
        "lon": [-111.1205, -111.381, -111.0],
        "pop": [798, 66573, 20],
    }
)


@pytest.mark.parametrize(
    "deg, label",
    [(0, "N"), (22, "N"), (23, "NE"), (90, "E"), (180, "S"), (225, "SW"), (315, "NW"), (359, "N")],
)
def test_bearing_labels(deg, label):
    assert bearing_label(deg) == label


def test_describes_distance_and_direction_from_nearest_place():
    p = Places(PLACES)
    # ~11 km north-west of Fort Chipewyan
    assert p.describe(58.79, -111.27) == "11 km NW of Fort Chipewyan, AB"


def test_very_close_says_near():
    assert Places(PLACES).describe(56.727, -111.381) == "near Fort McMurray, AB"


def test_far_from_anything_gives_coordinates_only():
    assert Places(PLACES).describe(70.0, -130.0) is None


def test_vectorised_describe_many():
    out = Places(PLACES).describe_many([58.79, 70.0], [-111.27, -130.0])
    assert out == ["11 km NW of Fort Chipewyan, AB", None]


def test_loads_bundled_file():
    from tests.conftest import REPO

    p = Places.from_csv(REPO / "data" / "places.csv")
    assert "Fort McMurray, AB" in p.describe(56.75, -111.40)


def test_labels_use_canadian_communities_only():
    """Coverage is Canada; a fire near Sarnia must not read 'S of Port Huron, MI'."""
    import pandas as pd

    from firewatch.places import Places

    df = pd.DataFrame(
        [
            {"name": "Port Huron", "admin": "MI", "lat": 42.9709, "lon": -82.4249, "pop": 28000},
            {"name": "Sarnia", "admin": "ON", "lat": 42.9745, "lon": -82.4066, "pop": 72000},
        ]
    )
    places = Places(df)
    assert places.describe(42.945, -82.425).endswith("Sarnia, ON")
    assert [p["name"] for p in places.nearby(42.945, -82.425)] == ["Sarnia, ON"]
