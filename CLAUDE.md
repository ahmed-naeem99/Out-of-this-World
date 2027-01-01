# FireWatch — Shared Claude Context

Auto-loaded by Claude Code. Both founders: pull before a session, push after significant changes.

## What it is
Near-real-time wildfire detection and validation for Canada. Raw NASA FIRMS thermal
detections → spatio-temporal clustering → explainable confidence score with a
persistent-heat-source penalty → static JSON → map. A public, live portfolio/demo
(decided 2026-11-28). v2 adds email sign-in, saved places and alerts (M1), season history (M4)
and an accessibility/performance pass (M5); public alerts wait for the co-founder's domain.

Live: https://ahmed-naeem99.github.io/Out-of-this-World/

## Read first
`docs/STATUS.md` first: current state, services, secret names, decisions, next steps.
`docs/SPEC.md` (v1 approved; § 13 deviations; § 14 v1.1) · `docs/VALIDATION.md` (what the
score does, honestly) · `docs/AUDIT.md` (what was wrong before) · `docs/OPERATIONS.md` (refresh triggers, maintenance, adding a past fire) · `docs/V2_PLAN.md` (audit + v2 milestones, decisions) · `README.md`.

## Architecture
- `pipeline/` Python package `firewatch` runs in GitHub Actions every 15 min (`deploy.yml`):
  fetch FIRMS (Canada bbox, 2-day window) → merge into an 8-day store kept on the orphan
  `data` branch → cluster → score → write `web/public/data/{live,replay}/*.json` → build →
  GitHub Pages. No server, no database.
- `web/` Vite + React 18 + TypeScript + MapLibre 6 + Zustand. All filtering is client-side.
  State (incl. `replay`, `layers`) is mirrored to the URL. Timeline playback changes layer
  filters only (feature property `tm` = minutes after t0); never re-upload data per frame.
- Past fires: `data/replays/<id>/` built by `analysis/build_replays.py`; listed in `index.json`.
- Secret: `NASA_FIRMS_API_KEY` (repo secret; locally in a root `.env`, git-ignored).

## Facts that are easy to get wrong
- FIRMS area API `day_range` max is 5 (GOES: 2). Bad key / bad range come back as plain text;
  the client raises `FirmsConfigError` so the workflow fails loudly.
- VIIRS S-NPP NRT has returned nothing since 2026-11-02; NOAA-20/21 are current.
- Don't quote precision on the labelled set (98.3% positives). Report recall and FP rejection.
- Shipped weights 0.60/0.20/0.05 + ×0.4 heat-source penalty. Changing weights means
  re-running `analysis/retune_weights.py` and keeping `tests/test_validation_regression.py` green.
- The heat-source mask (`data/static_sources.json`) comes from FIRMS archives for Canada and
  the US, 2012–2025. It does not use NASA's static flag. Rebuild yearly.
- Basemaps are OpenFreeMap (keyless). CARTO raster tiles now need an API key.
- Coverage is clipped to Canada (`data/canada.geojson`). The FIRMS box also covers the US strip.
- Events link the same fire across days (1.5 km / 36 h, VIIRS), but the SCORE comes from the
  validated 6 h scoring units (`cluster(df, continuity=False)`). Don't score merged events:
  it fails the winter false-positive regression test.
- GitHub's schedule is unreliable. The external cron-job.org trigger is documented in OPERATIONS.md.
- Python deps are pinned in `pipeline/requirements*.txt` (CI installs those; ranges live in
  pyproject.toml). State files beside the store (`wind.json`, `sensors.json`) persist via the
  `data` branch: anything written to the store folder survives between runs.
- M1 accounts/alerts (docs/M1_DESIGN.md): Supabase (Auth OTP + RLS) and Resend. The browser only
  ever gets the anon key; `firewatch alerts` (service role) runs as its own job after deploy.
  Keep `ALERTS_ALLOWLIST` set until the email domain is verified.
- Season history (M4, docs/M4_DESIGN.md): `firewatch/season.py` folds visible events into
  data-store/season.json each live run. Live ids change after 8 days, so season fires link by live id,
  then by place (2 km) and time (36 h). Published to data/season/<year>.json.
- pandas 3 datetimes may not be ns: use `detections.to_epoch_seconds`, never `astype(int64)//1e9`.

## Conventions
- TDD: tests first. `pipeline`: `pytest`, `ruff check`, `ruff format`. `web`: `npm run lint`,
  `npm run typecheck`, `npm test`, `npx playwright test` (after `firewatch replay` + `npm run build`).
- Never commit `.env`, `*.db`, `.claude/`, `data-store/`, `web/public/data/`, `analysis/data/raw/`.
- Keep the score explainable: every number in the UI traces to a breakdown entry.
- Brand: `#a02019` ember (Confirmed), `#dc452a` flame (Active), `#e8962e` amber (Potential),
  `#ffecc8` sand, `#b8b4b4` ash. Red is reserved for fire severity. Font: Manrope (Telegraf stand-in).
