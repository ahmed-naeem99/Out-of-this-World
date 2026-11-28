# FireWatch — Audit (2026-11-28)

> Snapshot of the system **before** the v1 rebuild. Every finding in §§ 2–5 is addressed in
> v1 (see SPEC § 13 and docs/VALIDATION.md); the key rotation in § 1 was done by Ahmed.

State of the project before the rebuild: what exists, what is broken, and what the
validation numbers actually support. Every finding below was reproduced, not inferred,
unless it is marked *(from code reading)*.

---

## 1. Repository (fixed on 2026-11-28)

| Before | After |
|---|---|
| 4 diverged branches (`main`, `dev`, `demo`, `islamic-relief-pilot`) + 2 stashes | One `main`. Old tips kept as tags `archive/*` |
| 7,825 tracked files, 101 MB `.git` (committed `venv/`, `node_modules/`, `.pyc`, `.db`) | 68 files, 10 MB `.git` |
| Current NASA FIRMS key readable at the tip of `main` and `dev` (public repo) | Replaced with `REDACTED_FIRMS_KEY` across all history |
| Two personal CV/resume PDFs in history | Removed from all history |
| 77 MB NFDB dump and 58 MB labelled CSV in git | NFDB git-ignored (public download); labelled set gzipped to 4.7 MB |
| Live backend only on `dev`, demo backend only on `demo`, analysis only on `dev` | All in one tree: `backend/` (demo lineage), `legacy/dev-live-backend/`, `analysis/` |

Both founders' commit authorship was preserved. A full pre-rewrite backup (every ref,
both stashes, env files, local DBs) is at `~/Dev/FireWatch-backup-2026-11-28/` on
Ahmed's machine.

**Still open — needs a person:**
- **Rotate the FIRMS key.** GitHub keeps `refs/pull/1/head` (old PR #1) read-only, and
  it still contains the key. A force-push cannot remove it, and old commit URLs remain
  viewable until GitHub garbage-collects them. Get a new key at
  https://firms.modaps.eosdis.nasa.gov/api/map_key/ and treat the old one as public.
  Optionally ask GitHub Support to purge cached views of the old commits.
- The co-founder's local clone still has the old history. They should re-clone rather
  than pull, or old objects could be pushed back.

---

## 2. The live system does not work

| # | Finding | Evidence |
|---|---|---|
| L1 | **The FIRMS API now rejects every request the collector makes.** The code asks for 7 days; the area API allows at most 5 (GOES: 2). | `HTTP 400 "Invalid day range. Expects [1..5]"` for all six sensors |
| L2 | VIIRS S-NPP NRT data stops at 2026-11-02 while every other feed runs to today. Cause not checked; the pipeline must treat any sensor going quiet as normal. | FIRMS `data_availability` endpoint |
| L3 | Old Lightsail IPs (`35.182.187.24`, `3.97.8.129`) no longer respond. Nothing is deployed. | `curl` timeout |
| L4 | The GitHub Actions pipeline was `disabled_manually`, had no key secret, and stored DBs as build artifacts that were never read back by the app. | `gh workflow list` (workflow removed in cleanup) |
| L5 | `hourly_loop.py` imports `DEFAULT_BBOX`, which does not exist on the demo-lineage `backend/`. It crashes on start. | code |

## 3. The validation claim does not hold up

The WBNP report (`docs/reports/`) and pitch quote **98% precision / 88% recall** at the
Active Alert tier. I reproduced the numbers exactly from `analysis/data/labeled_dataset.csv.gz`.
They are arithmetically right but do not show what they appear to show:

- The labelled set is **98.3% positives** (468,608 fire clusters vs 8,208 known false
  positives). Flagging *everything* scores 98.3% precision. The algorithm's 98.1% is
  below that baseline.
- The measure that matters is how many known false positives (FIRMS static/industrial
  sources) each tier **rejects**:

| Weights | Tier | Recall | Industrial FPs rejected |
|---|---|---|---|
| Original 0.60 / 0.20 / 0.05 | Active Alert ≥60 | 55.4% | 78.4% |
| **Deployed 0.90 / 0.10 / 0.10** | **Active Alert ≥60** | **88.1%** | **1.6%** |
| Deployed | Confirmed ≥85 | 54.3% | 78.4% |

  The "optimised" weights bought recall by letting essentially every industrial hotspot
  through the Active Alert tier. The grid search maximised F1 on a set where F1 is
  dominated by the majority class.
- `0.90 / 0.10 / 0.10` sums to 1.1 and is not a row in `grid_search_results.csv`
  (the grid capped the sum at 1.0). It was never directly evaluated.

**What does work (measured today, same data):** a penalty for cells with detections in
≥3 *prior* calendar months (computed causally, i.e. only from earlier data):

| | Active Alert recall | Industrial FPs rejected |
|---|---|---|
| Deployed weights, all years | 88.1% | 1.6% |
| + persistence penalty, all years | 86.9% | **91.7%** |
| + persistence penalty, held-out 2021–23 | 87.5% | **100%** |

Caveat: the false-positive labels come from FIRMS' own "static source" flag, which is
itself persistence-based, so this test is partly circular. It still shows the current
formula has no false-positive filtering at all, and that a persistence term is what
supplies it. The rebuild must re-validate on a non-circular test (§ SPEC 6.4).

## 4. Why it is slow

| # | Cause | Measured / location |
|---|---|---|
| P1 | Live matcher (`legacy/dev-live-backend`) compares every primary fire to every secondary row with `iterrows()` + `geodesic()` | **0.87 s per fire → 4.7 h for one replay week** (19,561 NOAA-20 fires) |
| P2 | Changing the AOI wipes every database, re-downloads, then the UI waits a hard-coded **15 s** and hopes | `MapComponent.js` `sleep(15000)` |
| P3 | Every validated fire is a React component with its own `Popup` and an infinite CSS animation (`ping-ring`) | *(from code reading)* thousands of animating DOM nodes |
| P4 | Raw endpoint returns up to 3,000 rows unfiltered by the visible map; all re-parsed on every toggle | `server.py` |
| P5 | Flask runs with `debug=True` on `0.0.0.0` (also a remote-code-execution risk via the Werkzeug debugger) | `server.py` |

The demo-lineage validator is fast (63k detections in 2.6 s) because it skips real
matching: it groups by a 0.01° grid cell and UTC date, which splits one fire across
cell edges and across midnight.

## 5. Correctness bugs

| # | Bug | Effect |
|---|---|---|
| C1 | `get_input_score` does substring tests: `'l' in 'nominal'` | "nominal" scores 0.2 (low) instead of 0.7 |
| C2 | Default AOI `AB_SK_BBOX` has `lon_max = -110`, which is the Alberta/Saskatchewan border | **Saskatchewan is excluded**: 6,361 NOAA-20 detections in the replay week, 0 validated fires shown |
| C3 | NOAA-20 is the only primary sensor (live code) | NOAA-20 gap ⇒ zero alerts even if NOAA-21 and S-NPP agree |
| C4 | Static veto hard-sets score to 10 within ~10 km of 8 hand-listed sites, including "Mountanious Region" and all of central Edmonton and Calgary | A Fort McMurray-scale fire would be silenced |
| C5 | `seed_demo_data.py` injects 6 fabricated detections (including a "Confirmed Fire" at 59.123, −111.456) into the "real NASA data" demo | Demo is not fully real data |
| C6 | `/api/fires` ignores `bbox`; `/api/raw_fires` caps each sensor at 500 rows silently | AOI and counts are wrong |
| C7 | `POST /api/run-pipeline` is unauthenticated and wipes all data for every viewer | Anyone can blank the map |
| C8 | Two tier systems: dev uses levels 2/3/4, demo uses 1/2/3. Sidebar dot colours (grey/cream/red) don't match marker colours (orange/red) | Legend is misleading |
| C9 | Raw popups show `Sensor: N/A` (field not returned by the API); time slider commits only on `mouseup` (no touch or keyboard) | UI bugs |
| C10 | "+25% triple-pass bonus" in pitch vs flat +0.15 (demo) / +0.25 (dev) in code | Inconsistent claim |
| C11 | `seed_demo_data.py` uses CWD-relative CSV paths; the documented `cd backend && python seed_demo_data.py` skips all 63k real rows with only a warning and seeds just the synthetic ones | Demo shows 1 fire instead of 332 |

## 6. What is worth keeping

- The product idea and the layered model (raw Layer 1 → validated Layer 2).
- The layout: top navbar, floating analytics card top-left, map controls bottom-right,
  Validated/Raw toggle with light/dark themes, brand palette (`#a02019`, `#dc452a`,
  `#ffecc8`, `#b8b4b4`).
- The explainable weighted score and three tiers.
- `analysis/`: the labelled dataset is valuable; the evaluation needs the fix in §3.
- Real Aug 10–17 2025 FIRMS data (`demo_data/`, 63,103 detections) for replay.
- Frontend utility tests (34 passing).
