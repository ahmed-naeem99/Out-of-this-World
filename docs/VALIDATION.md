# FireWatch scoring — validation (2026-11-28, updated 2026-11-29 for v1.1)

What the shipped scoring does and doesn't do, measured on held-out years.
Reproduce with `pipeline/.venv/bin/python analysis/retune_weights.py` (about 10 s);
raw numbers are in `analysis/data/retune_results.json`. The slow regression tests in
`pipeline/tests/test_validation_regression.py` fail if these numbers degrade.

## Method

- **Positives:** 468,608 VIIRS/MODIS/Landsat clusters in Alberta and Saskatchewan,
  2015–2023, that fall inside a CWFIS National Fire Database perimeter or near an NFDB
  fire point (built by `analysis/build_dataset.py` before this rebuild).
- **Known false positives:** 8,208 clusters made only of detections that NASA flags as
  static land sources (FIRMS `type = 2`).
- **Independent false positives:** 1,242 events built by the production pipeline (v1.1 event
  grouping) from
  every January–February VIIRS detection in Alberta and Saskatchewan, 2021–2023. There
  is no wildfire season then, and this set does not use NASA's static flag.
- **Split:** tune on 2015–2019, report on **2021–2023** (no 2020 in the set).
- **Heat-source mask, built causally:** clusters from year Y are scored with a mask
  built only from archive years before Y. The rule is a 0.02° cell with detections in at
  least 4 distinct months over at least 3 distinct years, dilated by one cell. It does
  not use NASA's static flag.
- **Base rate:** 98.3% of the labelled set is positive, so precision on this set says
  almost nothing. Flagging everything scores 98.3%. We report **recall** (share of
  confirmed fires shown) and **false-positive rejection** (share of known false positives
  hidden) instead.

## Results on 2021–2023 (held out)

| Scoring | Shown on map (score ≥ 40) | Active or above (≥ 60) | Confirmed (≥ 85) |
|---|---|---|---|
| | recall / FP rejected | recall / FP rejected | recall / FP rejected |
| Previously deployed (0.90 / 0.10 / 0.10, veto list) | 93.9% / **1.1%** | 91.2% / **1.4%** | 57.5% / 75.2% |
| Original design (0.60 / 0.20 / 0.05, no penalty) | 93.8% / 1.2% | 60.5% / 75.1% | 29.0% / 99.5% |
| **Shipped v1 (0.60 / 0.20 / 0.05 + heat-source penalty)** | **91.8% / 98.1%** | **59.4% / 99.9%** | **28.5% / 100%** |
| Max-recall alternative (0.90 / 0.05 / 0 + penalty) | 91.9% / 97.7% | 88.9% / 98.3% | 54.2% / 99.9% |

Independent winter set, shipped scoring: **80.2%** rejected at Active, 21.1% at ≥ 40
(81.0% with v1.0's event grouping; v1.1 links the same fire across days but scores it the same way).

### What this means in plain words

- **The map (everything ≥ 40) keeps 92% of confirmed fires and removes 98% of known
  industrial heat sources.** The deployed version removed 1%.
- **A lone, uncorroborated satellite pass is labelled Potential Anomaly, not Active.**
  It becomes Active once a second pass, a second satellite type, or a high-confidence
  reading agrees. That is why Active recall is 59%: about a fifth of real fires show up
  first as a single pass, which looks the same to the score as a winter false positive.
- **No weight setting passes all three of the SPEC 6.4 bars at the Active tier.**

| VIIRS weight | Active recall | Static-FP rejected | Winter FP rejected |
|---|---|---|---|
| 0.6 (shipped) | 59.4% | 99.9% | 80.2% |
| 0.7 | 59.4% | 99.9% | 72.5% |
| 0.8 | 69.5% | 99.5% | 56.7% |
| 0.9 | 88.9% | 98.3% | 21.1% |

  The bars were ≥ 85% recall, ≥ 90% static rejection and ≥ 80% winter rejection. Getting
  past 60% recall at Active would need features the score doesn't use yet, such as fire
  radiative power growth across passes. That is a product decision, recorded in SPEC § 13.

## Caveats

- The positive labels come from NFDB perimeters, so a detection inside a perimeter counts
  as a fire even if it was a flare on the edge of a burn. Recall is approximate.
- The static-flag false positives and the persistence mask both measure repetition at a
  location, so that comparison is partly circular. The winter set is the independent check.
- The labelled set counts detections per 0.01° cell-day, not satellite overpasses. The
  triple-pass bonus is approximated there by "3 or more VIIRS detections"; production
  counts distinct overpasses.
- GOES is not scored. There is no GOES archive to validate a weight against (SPEC § 12 Q4).
- The 2026 validation PDF in `docs/reports/` quotes 98% precision / 88% recall. Those
  figures are superseded by this page (see AUDIT § 3).
