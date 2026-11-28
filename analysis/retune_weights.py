"""
Re-validate and re-tune FireWatch scoring (SPEC section 6).

Fixes in method versus optimize_weights.py:
  * Reports the base rate and the share of known false positives each tier REJECTS,
    instead of precision on a 98%-positive set.
  * Adds the persistent heat-source penalty, with the mask built CAUSALLY: clusters from
    year Y are scored with a mask built only from archive years < Y.
  * Tunes on 2015-2019 and reports on 2021-2023 (the labelled set has no 2020).
  * Adds an independent negative set that does not use FIRMS' static-source flag:
    Jan-Feb VIIRS detections in Alberta/Saskatchewan, clustered and scored by the
    production pipeline code.

Inputs (git-ignored, see analysis/README.md):
  analysis/data/labeled_dataset.csv.gz
  analysis/data/raw/firms_country/viirs-snpp_<year>_Canada.csv  (2012-2023)

Run from the repo root:  pipeline/.venv/bin/python analysis/retune_weights.py
Writes analysis/data/retune_results.json and prints a summary.
"""

from __future__ import annotations

import itertools
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))

from firewatch import score as S  # noqa: E402
from firewatch.archive import read_archive  # noqa: E402
from firewatch.events import build_events  # noqa: E402
from firewatch.static_mask import CELL_DEG, StaticMask, cell_index  # noqa: E402

LABELLED = ROOT / "analysis" / "data" / "labeled_dataset.csv.gz"
ARCHIVE = ROOT / "analysis" / "data" / "raw" / "firms_country"
OUT = ROOT / "analysis" / "data" / "retune_results.json"

MIN_YEARS, MIN_MONTHS, DILATE = 3, 4, 1
TRAIN, TEST = range(2015, 2020), range(2021, 2024)
AB_SK = (-120.0, 49.0, -101.4, 60.0)
FP_REJECTION_FLOOR = 0.90


# --------------------------------------------------------------------------- masks
def cell_year_months(years) -> pd.DataFrame:
    rows = []
    for y in years:
        a = read_archive(str(ARCHIVE / f"viirs-snpp_{y}_Canada.csv"))
        i, j = cell_index(a.lat.to_numpy(), a.lon.to_numpy())
        when = pd.to_datetime(a.t, unit="s", utc=True)
        rows.append(pd.DataFrame({"i": i, "j": j, "y": y, "m": when.dt.month.to_numpy()}).drop_duplicates())
        print(f"  archive {y}: {len(a):,} detections", flush=True)
    return pd.concat(rows, ignore_index=True)


def causal_masks(cym: pd.DataFrame, years) -> dict[int, StaticMask]:
    masks = {}
    for y in years:
        prior = cym[cym.y < y]
        stats = prior.groupby(["i", "j"]).agg(months=("m", "size"), years=("y", "nunique"))
        hot = stats[(stats.months >= MIN_MONTHS) & (stats.years >= MIN_YEARS)].index
        cells = set()
        for a, b in hot:
            for da in range(-DILATE, DILATE + 1):
                for db in range(-DILATE, DILATE + 1):
                    cells.add((int(a) + da, int(b) + db))
        masks[y] = StaticMask(cells)
    return masks


# ------------------------------------------------------------------ labelled scoring
def score_labelled(df: pd.DataFrame, w: dict, persistent: np.ndarray) -> np.ndarray:
    """Vectorised equivalent of firewatch.score.score_event on the labelled features.
    Approximation: the labelled set has detection counts, not overpasses, so the
    triple-pass bonus uses n_viirs > 2 (as the original analysis did)."""
    fams = [("viirs", df.n_viirs, df.viirs_max_score), ("modis", df.n_modis, df.modis_max_score),
            ("landsat", df.n_landsat, df.landsat_max_score)]
    has_viirs = df.n_viirs.to_numpy() > 0
    total = np.zeros(len(df))
    extra = np.zeros(len(df))
    for f, n, s in fams:
        n, s = n.to_numpy(), s.to_numpy()
        wf = np.where(has_viirs, w.get(f, 0.0), S.MODIS_PRIMARY_WEIGHTS.get(f, 0.0))
        total += np.where(n > 0, wf * s, 0.0)
        extra += S.EXTRA_SCALE * wf * s * np.maximum(n - 1, 0)
    total += np.minimum(extra, S.EXTRA_CAP)
    n_fam = sum((n.to_numpy() > 0).astype(int) for _, n, _ in fams)
    total += np.where(n_fam >= 2, S.MULTI_SENSOR_BONUS, 0.0)
    total += np.where(df.n_viirs.to_numpy() > 2, S.TRIPLE_PASS_BONUS, 0.0)
    return np.minimum(100.0, 100.0 * total * np.where(persistent, S.PENALTY, 1.0))


def tier_metrics(scores, labels) -> dict:
    out = {}
    for name, t in (("confirmed", 85), ("active", 60), ("potential", 40)):
        shown = scores >= t
        out[name] = {
            "recall": float(shown[labels == 1].mean()),
            "fp_rejected": float((~shown)[labels == 0].mean()),
            "precision": float(labels[shown].mean()) if shown.any() else None,
        }
    return out


# -------------------------------------------------------------- independent winter set
def winter_negatives(masks: dict[int, StaticMask], weights: dict, years=TEST) -> dict:
    scores_masked, scores_plain = [], []
    for y in years:
        a = pd.read_csv(ARCHIVE / f"viirs-snpp_{y}_Canada.csv",
                        usecols=["latitude", "longitude", "acq_date", "acq_time", "confidence", "frp"],
                        dtype=str)
        a = a[a.acq_date.str[5:7].isin(["01", "02"])]
        lat, lon = a.latitude.astype(float), a.longitude.astype(float)
        a = a[(lon > AB_SK[0]) & (lat > AB_SK[1]) & (lon < AB_SK[2]) & (lat < AB_SK[3])]
        from firewatch.detections import from_firms_frame

        det = from_firms_frame(a, "VIIRS_SNPP_NRT")
        for mask, bucket in ((masks[y], scores_masked), (StaticMask.empty(), scores_plain)):
            ev = build_events(det, mask, weights)
            bucket.extend(e["score"] for e in ev)
    m, p = np.array(scores_masked), np.array(scores_plain)
    return {
        "events": int(len(m)),
        "rejected_at_active_with_mask": float((m < 60).mean()),
        "rejected_at_potential_with_mask": float((m < 40).mean()),
        "rejected_at_active_without_mask": float((p < 60).mean()),
        "rejected_at_potential_without_mask": float((p < 40).mean()),
    }


def main():
    print("Loading labelled clusters...")
    lab = pd.read_csv(LABELLED)
    lab = lab[lab.label.isin([0, 1])].reset_index(drop=True)
    print(f"  {len(lab):,} labelled ({(lab.label == 1).mean():.2%} positive)")

    print("Building causal masks from the VIIRS archive...")
    cym = cell_year_months(range(2012, 2024))
    masks = causal_masks(cym, sorted(set(lab.year)) + [2024])
    persistent = np.zeros(len(lab), dtype=bool)
    for y, mask in masks.items():
        sel = (lab.year == y).to_numpy()
        if sel.any():
            persistent[sel] = mask.contains(lab.lat_rnd.to_numpy()[sel], lab.lon_rnd.to_numpy()[sel])
    print(f"  clusters on masked cells: {persistent.mean():.2%} "
          f"(positives {persistent[lab.label == 1].mean():.2%}, negatives {persistent[lab.label == 0].mean():.2%})")

    train = lab.year.isin(TRAIN).to_numpy()
    test = lab.year.isin(TEST).to_numpy()
    y = lab.label.to_numpy()
    nopen = np.zeros(len(lab), dtype=bool)

    grid = []
    for wv, wm, wl in itertools.product(np.arange(0.40, 0.951, 0.05), np.arange(0.0, 0.301, 0.05),
                                        np.arange(0.0, 0.151, 0.05)):
        w = {"viirs": round(float(wv), 2), "modis": round(float(wm), 2), "landsat": round(float(wl), 2)}
        if sum(w.values()) > 1.0 + 1e-9:
            continue
        s = score_labelled(lab[train], w, persistent[train])
        m = tier_metrics(s, y[train])["active"]
        grid.append((w, m["recall"], m["fp_rejected"]))
    ok = [g for g in grid if g[2] >= FP_REJECTION_FLOOR]
    best = max(ok, key=lambda g: (round(g[1], 3), -g[0]["viirs"]))
    print(f"  max-recall on train: {best[0]}  recall {best[1]:.3f}  FP rejected {best[2]:.3f}")

    # No weight set meets all three SPEC 6.4 bars (see docs/VALIDATION.md), so record the
    # trade-off for a range of VIIRS weights and ship the one chosen by product decision.
    candidates = []
    for wv in (0.6, 0.7, 0.8, 0.9):
        w = {"viirs": wv, "modis": 0.2 if wv == 0.6 else 0.1, "landsat": 0.05}
        m = tier_metrics(score_labelled(lab[test], w, persistent[test]), y[test])
        wn = winter_negatives(masks, w)
        candidates.append({"weights": w, "test_tiers": m, "winter": wn})
        print(f"  {w}: active recall {m['active']['recall']:.3f}, static-FP rejected "
              f"{m['active']['fp_rejected']:.3f}, winter rejected {wn['rejected_at_active_with_mask']:.3f}")
    weights = dict(S.WEIGHTS)

    report = {"base_rate_positive": float(y.mean()), "mask_rule": {"min_years": MIN_YEARS, "min_months": MIN_MONTHS,
              "dilate": DILATE, "cell_deg": CELL_DEG}, "penalty": S.PENALTY, "chosen_weights": weights, "candidates": candidates, "variants": {}}
    variants = {
        "original_0.60_0.20_0.05_no_penalty": ({"viirs": .6, "modis": .2, "landsat": .05}, nopen),
        "deployed_0.90_0.10_0.10_no_penalty": ({"viirs": .9, "modis": .1, "landsat": .1}, nopen),
        "original_weights_with_penalty": ({"viirs": .6, "modis": .2, "landsat": .05}, persistent),
        "max_recall_with_penalty": (best[0], persistent),
        "shipped_with_penalty": (weights, persistent),
    }
    for name, (w, pen) in variants.items():
        report["variants"][name] = {
            split: tier_metrics(score_labelled(lab[sel], w, pen[sel]), y[sel])
            for split, sel in (("train_2015_2019", train), ("test_2021_2023", test))
        }
    print("Scoring the independent Jan-Feb AB/SK negative set (2021-2023)...")
    report["winter_negatives_test"] = winter_negatives(masks, weights)

    OUT.write_text(json.dumps(report, indent=2))
    print(json.dumps({k: v["test_2021_2023"]["active"] for k, v in report["variants"].items()}, indent=1))
    print(json.dumps(report["winter_negatives_test"], indent=1))
    print(f"-> {OUT}")


if __name__ == "__main__":
    main()
