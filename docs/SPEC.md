# FireWatch v1 — Specification

**Status: APPROVED by Ahmed (2026-11-28) and built.** Section 13 records where the build
differs from this text and why. Section 12's open questions were answered as listed there.
Background and evidence for every "why" is in [`AUDIT.md`](AUDIT.md).

Decided with Ahmed on 2026-11-28:
- Purpose: **public portfolio / demo** that is genuinely live. No accounts.
- v1 adds **Aug 2025 replay mode** and a **working notification bell**.
- Scoring: **fix it and keep it explainable**. Same weighted-score idea and tiers, plus a
  persistent-heat-source penalty, re-tuned and honestly reported.
- Hosting: **free**.

---

## 1. Goals and non-goals

**Goals**
1. A public URL that always opens instantly (no cold start) and shows validated wildfire
   alerts for Canada, refreshed about every 15 minutes from NASA FIRMS.
2. The same app replays the real Aug 10–17 2025 fire week, so the demo is impressive
   even in winter.
3. Every score can be explained on screen: which sensors saw it, what each contributed,
   and any penalty applied.
4. Looks clearly better than today while keeping today's layout and brand.
5. Runs at $0/month with no server to babysit.

**Non-goals for v1:** accounts / sign-in, email or SMS alerts, per-community AOIs saved
server-side, coverage outside Canada, ML classifier, mobile apps. The data model leaves
room for alerts later (§ 9).

## 2. Users and core flows

Audience: people you send the link to (recruiters, investors, agencies, pilot prospects).

| Flow | Must work like this |
|---|---|
| Open the link | Map of Canada with current validated fires within 2 s on broadband. Header says when data was last updated. |
| Inspect a fire | Click a marker → detail panel: tier, score, location, time (UTC + local), each contributing detection with sensor and confidence, score breakdown, penalty flag if any. Link to view the spot on FIRMS. |
| Filter | Tier toggles, time range (last 24 h … last 7 days), Validated ⇄ Raw layer. Instant, no network calls. |
| Area of interest | Draw a box on the map, type coordinates, or pick a preset (Canada, BC, AB, SK, MB, ON, QC, NWT). Counts and bell scope to it. Stored in the URL so a link reproduces the view. |
| Replay | Switch Live ⇄ "Aug 2025 replay". A banner makes the mode obvious. The time range anchors to Aug 17 2025 23:59 UTC. |
| Notifications | Bell shows a badge with the number of new Confirmed/Active fires in the AOI since your last visit; the list flies the map to each. |
| No fires | Quiet season is normal: show "No validated fires in this area in the last N days", plus a one-click "Try the Aug 2025 replay". |
| Data stale / feed down | If the newest data is >3 h old, the status pill turns amber with "Data delayed". Per-sensor status in a popover. |

## 3. Architecture

### 3.1 Recommendation: static-first, no server

The current design (Flask + SQLite + a loop, AOI change triggers a re-fetch) is why it
needed a paid always-on box and why it was slow. None of it is required: FIRMS data
changes at most every few minutes, Canada's 5-day feed is about 7,500 rows (~0.5 MB),
and filtering by area is cheap in the browser.

```
GitHub Actions (cron */15)                     GitHub Pages (static, CDN)
┌────────────────────────────┐   commit to    ┌─────────────────────────────┐
│ firewatch pipeline (Python) │ ─ data branch ─▶│ index.html + JS bundle       │
│  1 fetch FIRMS (Canada)     │   + deploy     │ data/live/latest.json        │
│  2 merge 8-day store        │                │ data/live/meta.json          │
│  3 cluster + score          │                │ data/replay/2025-08.json     │
│  4 export JSON              │                │ data/static_sources.json     │
└────────────────────────────┘                └─────────────────────────────┘
             ▲ FIRMS_MAP_KEY (Actions secret)            ▲ browser loads, filters, renders
```

- **Coverage:** one fixed bbox `-141,41,-52,84` (Canada plus the US border strip). The AOI
  becomes a client-side filter and map zoom, so changing it is instant and never blanks
  the map (fixes AUDIT P2, C6, C7).
- **State:** the rolling 8-day detection store (so "last 7 days" works despite the 5-day
  API cap) lives as a compressed file on an orphan `data` branch, force-pushed with one
  commit per run so the repo doesn't grow. Those pushes also count as repo activity,
  which keeps GitHub from auto-disabling the schedule after 60 days.
- **Freshness:** cron every 15 min. GitHub warns scheduled runs can be delayed under load.
  FIRMS NRT data itself arrives ~3 h after the satellite pass, so a delay of a few minutes
  is immaterial. `meta.json` records the real update time and the UI shows it.
- **Cost:** $0. Actions minutes are free for public repos; Pages is free (soft 100 GB/month).
- **Secrets:** the FIRMS key only exists as an Actions secret. It never ships to the browser.

### 3.2 Alternative (only if you want a real server)

Render free web service with the Flask API. Downsides, from Render's docs: sleeps after
15 min idle and takes **~1 min** to wake (the first visitor watches a loading page),
512 MB RAM, **no persistent disk** (SQLite is wiped on every restart), and no free
background worker for the 15-min loop. Railway's free plan is $1/month of usage, no custom
domain, and sleeps. Neither is better than 3.1 for this app. Vercel/Netlify/Cloudflare
Pages would work as well as GitHub Pages for the static half if you prefer them.

## 4. Repository layout (target)

```
pipeline/                 Python package `firewatch` (replaces backend/)
  firewatch/firms.py        FIRMS client: retries, 5-day cap, per-sensor status
  firewatch/confidence.py   exact confidence normalisation (fixes C1)
  firewatch/cluster.py      spatio-temporal clustering (vectorised, KD-tree)
  firewatch/score.py        scoring + tiers + breakdown
  firewatch/static_mask.py  persistent heat-source mask lookup
  firewatch/store.py        rolling 8-day detection store
  firewatch/export.py       JSON writers (schema in § 7)
  firewatch/cli.py          `firewatch run | replay | mask`
  tests/
web/                      Vite + React app (replaces frontend/fire-map-frontend/)
analysis/                 offline validation (kept, evaluation fixed per § 6.4)
data/replay/              Aug 2025 source CSVs (moved from demo_data/, synthetic rows dropped)
docs/                     AUDIT, SPEC, brand, reports, user guide
.github/workflows/        ci.yml (tests on PR), pipeline.yml (cron), pages.yml (deploy)
```
`backend/`, `frontend/`, and `legacy/` are deleted once their replacements pass tests.

## 5. Pipeline

### 5.1 Ingestion
- Sensors: `VIIRS_NOAA20_NRT`, `VIIRS_NOAA21_NRT`, `VIIRS_SNPP_NRT`, `MODIS_NRT`,
  `LANDSAT_NRT` with `day_range=2`, overlapping the store, so each run is ~6 small requests.
  `GOES_NRT` with `day_range=1` is fetched for the raw layer only (see § 12 Q4).
- Each sensor fails independently: a failure or empty response marks that sensor
  `stale`/`down` in `meta.json`, and the run continues with the rest.
- Retries: 3 attempts with backoff on 5xx and timeouts. Respect the key's limit of
  5,000 transactions per 10 min (we use about 6).
- Rows are deduplicated on `(sensor, lat, lon, acq_date, acq_time)`. The store keeps 8 days.
- `HTTP 400 "Invalid day range"` or `"Invalid MAP_KEY"` fails the run loudly (red CI),
  so an API change is noticed the day it happens, not months later.

### 5.2 Confidence normalisation (exact matches, fixes C1)

| Input | Score |
|---|---|
| `h`, `high`; MODIS/numeric ≥ 85 | 1.0 |
| `n`, `nominal`, `m`, `medium` (Landsat); numeric 60–84 | 0.7 |
| `l`, `low`; numeric < 60 | 0.2 |
| anything else | 0.2, and logged |

### 5.3 Clustering
Replaces both the 0.01° grid (splits fires at cell edges and midnight) and the
O(n²) geodesic loop (4.7 h).
- Build a KD-tree on equirectangular-projected coordinates. Link two detections if they
  fall within the **pair's** distance *and* time threshold. The threshold is the looser
  of the two sensor families': VIIRS 5 km / 6 h, MODIS 3 km / 3 h, Landsat 1 km / 72 h,
  GOES 10 km / 15 min (unchanged from the original design).
- A cluster is a connected component, capped at 24 h span so a week-long fire becomes
  daily clusters (the map shows the newest; the detail panel lists its history).
- **Any** VIIRS satellite can anchor a cluster (fixes C3). Cluster position = FRP-weighted
  centroid; time = latest detection.
- Budget: 63k detections (the replay week) clustered and scored in **< 10 s** on a
  GitHub runner.

### 5.4 Scoring (explainable)
```
base    = Σ over families present [ w_f × best_conf_f ]
        + Σ over extra detections   [ 0.2 × w_f × conf ]      (capped at +0.20 total)
bonus   = +0.15 if ≥ 2 families agree
        + +0.15 if ≥ 3 distinct VIIRS overpasses
penalty = × 0.4 if the cluster centre is in the persistent-heat-source mask
score   = min(100, 100 × (base + bonus) × penalty)
```
- Weights `w_f` come from the re-tuning in § 6.4. Starting point: VIIRS 0.60, MODIS 0.20,
  Landsat 0.05. The deployed 0.90/0.10/0.10 is dropped (AUDIT § 3).
- No-VIIRS clusters use the existing MODIS-primary weight set.
- The hand-written "static veto" list is removed (fixes C4). Known industrial sites become
  part of the mask: penalty plus a visible `persistent_heat_source` flag, never a silent 10.
- Every exported cluster carries its breakdown (`contributions[]`, `bonuses[]`,
  `penalty`), which is what the UI shows.

**Tiers (one system everywhere, fixes C8)**

| Tier | Score | Colour | Shown by default |
|---|---|---|---|
| Confirmed Fire | ≥ 85 | `#a02019` deep red | yes |
| Active Alert | 60–84 | `#dc452a` red-orange | yes |
| Potential Anomaly | 40–59 | `#f2a541` amber | yes |
| (filtered) | < 40 | — | raw layer only |

### 5.5 Persistent heat-source mask
- Built offline by `firewatch mask` from the FIRMS VIIRS standard-processing archive
  (2018–2025, Canada): a 0.02° (~2 km) cell is "persistent" if it has detections in
  ≥ 3 distinct calendar months across ≥ 2 years *outside* NFDB fire perimeters.
- Shipped as `data/static_sources.json` (expected < 200 KB), rebuilt yearly.
- In the measured test this took Active Alert's industrial-FP rejection from 1.6% to 92%
  for about 1 point of recall (AUDIT § 3). § 6.4 has the acceptance bar.

### 5.6 Replay
`firewatch replay` runs the exact same pipeline over `data/replay/*.csv` (Aug 10–17 2025),
**without** the 6 synthetic rows (fixes C5), and writes `data/replay/2025-08.json`.
Built in CI, so it always reflects the current algorithm.

## 6. Validation (the claims we will be able to make)

### 6.1 Metrics we report
Per tier: **recall** on NFDB-confirmed fires, **industrial-FP rejection rate**, and
**alerts per 1,000 km² per day** in non-fire months (Jan–Feb). Precision is reported
only next to the base rate, never alone.

### 6.2 Data split
Tune on 2015–2019, report on 2021–2023 (no 2020 in the set). No tuning on the test years.

### 6.3 Non-circular check
The current FP labels reuse FIRMS' static flag. We add an independent negative set:
**Jan–Feb detections in the AB/SK boreal and prairie zones** (no wildfire season) from
the SP archive. These are labelled FP without using the static flag.

### 6.4 Acceptance bar for v1 scoring
On the 2021–23 test years, Active Alert (≥ 60) must reach:
- recall ≥ 85% of NFDB-confirmed clusters, **and**
- ≥ 90% rejection of static-flag FPs, **and**
- ≥ 80% rejection of the Jan–Feb independent negatives.

If the bar is not met, I report the best achieved numbers and stop for a decision. The
WBNP report and pitch numbers are regenerated from this evaluation.

## 7. Data contract (pipeline → web)

`meta.json`
```json
{ "generated_at": "2026-11-28T20:15:00Z", "mode": "live",
  "window": { "from": "2026-11-21T00:00:00Z", "to": "2026-11-28T20:15:00Z" },
  "bbox": [-141, 41, -52, 84], "algorithm_version": "2.0.0",
  "sensors": [ { "id": "VIIRS_NOAA20_NRT", "status": "ok", "latest_detection": "2026-11-28T17:42:00Z", "rows": 1105 } ] }
```
`latest.json` uses columnar arrays (≈ 3× smaller than row objects; Pages serves it gzipped):
```json
{ "clusters": { "id": [], "lat": [], "lon": [], "t": [], "score": [], "tier": [],
                "n_det": [], "families": [], "persistent": [], "first_seen": [] },
  "breakdown": { "<id>": { "contributions": [], "bonuses": [], "penalty": 1.0, "detections": [] } },
  "raw": { "lat": [], "lon": [], "t": [], "sensor": [], "conf": [], "frp": [] } }
```
Budgets: live file ≤ 1.5 MB gzipped in peak season; replay ≤ 2 MB gzipped (measured: the
63k raw replay rows are 404 KB gzipped).

## 8. Frontend

### 8.1 Stack
- **Vite + React 18 + TypeScript** (replaces Create React App, which is unmaintained).
- **MapLibre GL JS** (WebGL) instead of Leaflet + per-marker React components. It draws
  60k points as one GPU layer and clusters natively, which fixes AUDIT P3/P4. Same CARTO
  light/dark and Esri satellite basemaps. See § 12 Q3 if you would rather stay on Leaflet.
- State: one small store (Zustand) for filters/AOI/mode, mirrored to the URL.
- No backend calls except fetching the static JSON (one request per mode, cached).

### 8.2 Layout (kept) and design upgrades

```
┌──────────────────────────────────────────────────────────────────────────┐
│ [logo] FIREWATCH   Validated Incident Monitoring   ●Live · updated 6m ago │
│                         [Live | Replay Aug 2025]  [Validated|Raw]  🔔3    │
├──────────────────────────────────────────────────────────────────────────┤
│ ┌───────────────────────┐                                                │
│ │ Analytics         [–] │                                  ┌──────────┐  │
│ │ 128 fires in view     │                                  │ detail   │  │
│ │ ▇▇▇▁▁▃▅▇ last 7 days  │         MAP                      │ drawer   │  │
│ │ Time  [24h|3d|7d]     │                                  │ (on      │  │
│ │ Tiers ■ Confirmed  41 │                                  │  click)  │  │
│ │       ■ Active     63 │                                  └──────────┘  │
│ │       ■ Potential  24 │                                     [layers]   │
│ │ Area  [Canada ▾] [▭]  │                                     [ + ]      │
│ └───────────────────────┘ legend · attribution                [ – ]      │
└──────────────────────────────────────────────────────────────────────────┘
```
- Keeps the navbar, the floating analytics card top-left, controls bottom-right, and
  Validated (light) / Raw (dark) themes.
- Adds: the real logo (extracted from the brand manual as SVG), a status pill, Live/Replay
  switch, per-tier counts, a 7-day sparkline, a detail drawer with the score breakdown as a
  stacked bar, a map legend, a draw-a-box AOI tool, and region presets.
- Markers: tier-coloured circles sized by score. Only Confirmed fires get the pulse ring,
  so motion means something and the GPU cost stays flat.
- Typography: Telegraf is the brand font but is commercial. v1 uses a free geometric
  sans as a stand-in (§ 12 Q5); headings in 800 weight as the brand manual specifies.
- Responsive: below 768 px the analytics card becomes a bottom sheet and the drawer goes
  full-screen.
- Accessibility: keyboard-operable controls (fixes the mouse-only slider, C9), visible
  focus, tier shown by text and shape, not colour alone, WCAG AA contrast, and
  `prefers-reduced-motion` turns the pulse off.
- "Sign In" button is removed (no accounts in v1).

### 8.3 Notification bell
- Scope: Confirmed + Active Alert clusters inside the current AOI.
- "New" = `first_seen` later than the `lastSeenAt` stored in `localStorage`. Opening the
  panel marks them seen. In replay, "new" means the last 24 h of the replay window.
- Up to 20 items: tier chip, place (nearest named locality from a small bundled list),
  relative time. Click → fly to the fire and open its drawer.
- The browser tab title shows the count, e.g. `(3) FireWatch`.

### 8.4 Performance budgets (checked in CI where possible)

| Metric | Budget |
|---|---|
| First load, cold cache, fast 4G profile | map interactive < 2.5 s |
| App JS (excluding MapLibre) | < 150 KB gzipped |
| Toggle a filter / change AOI | < 100 ms, no network |
| Pan/zoom with 63k raw replay points | no long tasks > 50 ms (Chrome trace) |
| Lighthouse (desktop) | Performance ≥ 90, Accessibility ≥ 95 |

## 9. Built so alerts can come later
Clusters have stable ids (`hash(anchor sensor, lat 3dp, lon 3dp, first_seen)`) and
`first_seen` timestamps. Email/SMS alerts would only need a subscriber list plus "new ids
since the last run" diffing, without changing the data contract. Not built in v1.

## 10. Testing plan (written after you approve this spec, before the code)

**Pipeline (pytest)**
- Confidence table § 5.2, including `nominal` → 0.7 and Landsat `m`.
- Clustering: two detections either side of a 0.01° grid line merge; a fire across UTC
  midnight stays one cluster; sensors just outside a distance or time threshold do not
  merge; NOAA-21 + S-NPP with no NOAA-20 still validates (C3 regression).
- Scoring golden cases with hand-computed scores, tier boundaries at exactly 40/60/85,
  persistent penalty applied and flagged, breakdown sums to the score.
- FIRMS client against recorded responses: OK, empty CSV, 400 day-range, invalid key,
  5xx then success, one sensor down.
- Store: 8-day expiry, dedupe across overlapping runs.
- Export: JSON validates against a schema; sizes within budget for the replay week.
- Performance: replay week end-to-end < 10 s.
- Validation regression: § 6.4 bar as a test over the bundled labelled set (marked slow).

**Web (Vitest + React Testing Library)**
- Filters, time window maths (live vs replay anchor), AOI parsing/validation and
  presets, URL round-trip, bell "new since" logic, empty and stale states, time formatting.

**End-to-end (Playwright, against a production build with fixture JSON)**
- Loads and shows counts; click a fire opens its breakdown; draw an AOI filters counts;
  switching to Replay shows the banner; the bell badge clears; mobile viewport bottom sheet.

**CI:** `ci.yml` runs all of the above on every PR. `pipeline.yml` runs the live job,
then a smoke check that the published `meta.json` is < 1 h old.

## 11. Delivery plan

| Milestone | Content | Gate |
|---|---|---|
| M0 | Clean up and consolidate the repo | **done** (AUDIT § 1) |
| M1 | Questions, audit, this spec | **your review** |
| M2 | Tests from § 10 (failing) + fixtures | — |
| M3 | Pipeline + mask + re-validation | § 6.4 numbers to you |
| M4 | Web app | screenshots to you |
| M5 | Deploy: secret, Pages, cron, optional custom domain | live URL |
| M6 | Docs: README, user quick-start, regenerated validation report, CLAUDE.md | — |

## 12. Open questions for your review

1. **Hosting:** OK with static-first on GitHub Pages + Actions (§ 3.1)? I can set all of it
   up myself with your GitHub login. The only thing I need from you is a **new FIRMS key**,
   which I would store as a repo secret.
2. **Domain:** `outofthisworld.ca` is registered (DNS at Rebel.ca) and the 2026 report uses
   `hello@outofthisworld.ca`. Is it yours? If so, the plan is `firewatch.outofthisworld.ca`:
   one CNAME record at Rebel that you add (or I can add it through your browser if you log
   in). Otherwise the URL is `ahmed-naeem99.github.io/<repo>`.
3. **Map library:** MapLibre (recommended, § 8.1) or stay on Leaflet with a canvas layer
   (smaller change, slower with the full replay)?
4. **GOES:** it has no archive in the labelled set, so its 0.15 weight has never been
   tested. Keep it raw-layer-only in v1 (my default), or score it untested?
5. **Font:** do you have a Telegraf licence/web files? If not I will use a free stand-in.
6. **Repo name:** rename `Out-of-this-World` → `firewatch`? GitHub redirects the old URL.
7. **Co-founder:** should Mahnoor review this before M2? Their local clone needs a fresh re-clone either way.

Answers (2026-11-28): 1 yes, GitHub Pages; 2 no domain access yet, so use the github.io URL;
3–6 not specified, so the defaults above were used (MapLibre, GOES raw-only, free font, keep
the repo name); 7 Mahnoor re-clones later.

## 13. As built (2026-11-28)

| Area | Spec said | Built | Why |
|---|---|---|---|
| Pair matching window (5.3) | Looser of the two families | **Stricter-distance family's window** (VIIRS–MODIS 3 km/3 h, VIIRS–Landsat 1 km/72 h) | Matches the original FireWatch design; "looser" would let a VIIRS pixel link to Landsat 5 km away |
| Event span (5.3) | Components capped at 24 h | One event per connected component, **scored on its latest 24 h**; `first_seen` keeps the full history | Splitting a continuing fire daily made the bell re-announce the same fire every day |
| Event position | FRP-weighted centroid | Location of the **strongest recent detection** | A centroid can fall off a curved fire front |
| Heat-source mask (5.5) | ≥3 months over ≥2 years outside NFDB perimeters | **≥4 months over ≥3 years**, 1-cell dilation, from the VIIRS archive for **Canada and the US** (2012–2025); no perimeter clipping | Perimeter shapefiles were not available; the 3-year rule keeps one-season fires and overwintering fires out (tested). US archives were added after Indiana steel mills scored as Confirmed fires |
| Weights (5.4, 6.4) | Re-tune to meet the 6.4 bar | **0.60 / 0.20 / 0.05 + penalty**. No weight set meets all three bars | See docs/VALIDATION.md. Decision needed: keep the conservative Active tier, or raise the VIIRS weight to 0.9 for 89% Active recall with 21% winter rejection |
| Validation (6.3) | Jan–Feb independent negatives | Done: production pipeline over 2021–23 Jan–Feb AB/SK VIIRS | — |
| WBNP report | Regenerate | **Not regenerated**; superseded by docs/VALIDATION.md | The PDF generator depends on perimeter files not in the repo |
| Basemaps (8.1) | CARTO light/dark | **OpenFreeMap** Positron/Dark vector styles; Esri imagery | CARTO now watermarks keyless tiles ("API KEY REQUIRED") |
| Place names | Bundled list in the browser | Computed by the pipeline (GeoNames, CC BY 4.0) and shipped in the JSON | Keeps the app bundle small |
| Potential colour | `#f2a541` | `#e8962e` | `#f2a541` was too faint on the light basemap |
| Font (12 Q5) | Telegraf if licensed | **Manrope** (self-hosted, OFL) | No Telegraf licence available |
| Time ranges | 24 h … 7 days | 24 hours / 3 days / 7 days segmented control | — |
| Raw layer filters | Tier toggles | Confidence legend only (no toggles) | Raw shows everything by definition |
| Budgets (8.4) | App JS < 150 KB gz | 57 KB gz app + 273 KB gz MapLibre (separate chunk) | — |
| Pipeline speed (5.3) | Replay week < 10 s | ~2 s locally (old live matcher: ~4.7 h) | — |

## 14. v1.1 (2026-11-29): motion, deeper fires, layers, past fires

Requested by Ahmed on 2026-11-28 ("build the first 4 ideas"), plus fixes.

**Fixes**
| Problem | Cause | Fix |
|---|---|---|
| US fires on the map | The FIRMS box includes the US border strip; nothing clipped it | Pipeline clips to Canada's outline (`data/canada.geojson`, Natural Earth 1:50m) |
| Page never updated | (a) GitHub's scheduler had not fired once since launch; (b) Pages caches data for 10 min; (c) the page only re-checked every 5 min with the cache on | Off-peak cron + documented external trigger (docs/OPERATIONS.md); cache-busting queries; poll the tiny meta file every 2 min and on tab focus, then download only new runs |
| Aug 2025 replay | Removed at Ahmed's request | Replaced by a "Past fires" menu (below) |
| Sidebar too narrow; coordinates hidden | — | 400 px panel; coordinate fields open by default and synced to presets and drawn boxes |

**1. Motion.** Bottom timeline with a detection histogram, drag-to-scrub and Play (the
whole range in about 16 s). Moving the playhead updates layer filters and colours only;
no data is re-uploaded. Zoom levels: glow heatmap (country) → growth rings, outlines and
spread arrows (mid) → true-size satellite pixels coloured by age, with a glow on the last
6 h (close). Confirmed fires still pulse; motion stops for reduced-motion users.

**2. Fire detail.** Official record (National Fire Database match for past fires),
score breakdown, growth (spread direction and speed, per-pass intensity and cumulative
pixel area), conditions (Open-Meteo weather and 24 h wind outlook; archive weather for past
fires; CWFIS fire danger and fuel type), smoke forecast (Open-Meteo/CAMS PM2.5, 48 h),
three nearest communities, and a copy-link button. Each external section fails on its own.

**3. Layers.** Smoke forecast (ECCC FireWork, animated over 48 h), live GOES imagery (NASA
GIBS; daily VIIRS true colour for past fires), fire danger and burned areas (CWFIS), rain
radar (ECCC), and animated wind particles (Open-Meteo grid, refreshed at most every 3 h).
Layers are kept in the URL.

**4. Time ranges and past fires.** 6 h and 12 h added. Two past fires, scored by the same
pipeline: Fort McMurray (Horse River, Apr 30–May 7, 2016) and the Northwest Territories
(Yellowknife / Hay River / Behchokǫ̀ area, Aug 10–17, 2023). Built by
`analysis/build_replays.py` from the FIRMS archives.

**Event identity vs scoring.** A fire burning for days is now one event: VIIRS detections
within 1.5 km and 36 h are linked, bridging the overnight gap between passes. Scoring is
unchanged. Each event's score is that of its strongest recent scoring unit, built with the
original validated linking and scored on that unit's latest 24 h. The validation numbers
(docs/VALIDATION.md) therefore still hold, and the regression tests guard them: linking
across days *and* scoring the merged event dropped winter false-positive rejection from
81% to 79%, so that version was rejected.

**Not done / known limits**
- Live agency-record matching: the CWFIS active-fires feed is offline outside fire season.
  The matcher (`firewatch.records`) is ready for it once the in-season feed is available.
- Growth "area" is the sum of satellite pixels with fire, not mapped burned area.
- 21st.dev was not used: its CLI requires an interactive sign-in (`npx @21st-dev/cli login`).
