"""Guards the validated scoring numbers (docs/VALIDATION.md).

Needs the git-ignored FIRMS country archives (analysis/README.md); skipped without them.
"""

import json
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
ARCHIVE = REPO / "analysis" / "data" / "raw" / "firms_country"

pytestmark = [
    pytest.mark.slow,
    pytest.mark.skipif(
        not (ARCHIVE / "viirs-snpp_2023_Canada.csv").exists(), reason="FIRMS archive not downloaded"
    ),
]


@pytest.fixture(scope="module")
def results(tmp_path_factory):
    sys.path.insert(0, str(REPO / "analysis"))
    import retune_weights as R

    R.OUT = tmp_path_factory.mktemp("v") / "r.json"
    R.main()
    return json.loads(R.OUT.read_text())


def test_shipped_weights_reject_known_industrial_sources(results):
    t = results["variants"]["shipped_with_penalty"]["test_2021_2023"]
    assert t["active"]["fp_rejected"] >= 0.99
    assert t["potential"]["fp_rejected"] >= 0.95


def test_shipped_weights_keep_most_confirmed_fires_on_the_map(results):
    t = results["variants"]["shipped_with_penalty"]["test_2021_2023"]
    assert t["potential"]["recall"] >= 0.90
    assert t["active"]["recall"] >= 0.55


def test_independent_winter_negatives_mostly_rejected_at_active(results):
    assert results["winter_negatives_test"]["rejected_at_active_with_mask"] >= 0.80


def test_previous_deployed_weights_documented_as_failing(results):
    t = results["variants"]["deployed_0.90_0.10_0.10_no_penalty"]["test_2021_2023"]
    assert t["active"]["fp_rejected"] < 0.05
