# FireWatch — Shared Claude Context

Auto-loaded by Claude Code. Both founders: pull before a session, push after significant changes.

## What it is
Near-real-time wildfire detection and validation for Canada. Raw NASA FIRMS thermal
detections (Layer 1) → cross-sensor clustering + explainable confidence score →
validated alerts (Layer 2). Current purpose: a public, live portfolio/demo (decided
2026-11-28). The Islamic Relief pilot (May–Oct 2026) is over. Accounts and SMS/email
alerts are out of scope for v1.

## Where things stand (2026-11-28)
- Repo consolidated to a single `main`. Old branch tips are tags `archive/{main,dev,demo,islamic-relief-pilot}`.
  History was rewritten to remove a leaked FIRMS key and personal files. **Re-clone; do not pull into an old clone.**
- The old FIRMS key is compromised. Use a new one, only via `.env` locally or the `FIRMS_MAP_KEY` Actions secret.
- **Read `docs/AUDIT.md` and `docs/SPEC.md` first.** The spec is under review; build order is
  tests → pipeline → web → deploy (SPEC § 11). Do not start coding before the spec is approved.

## Facts that are easy to get wrong
- FIRMS area API: `day_range` max is **5** (GOES: 2). The old code used 7 and gets HTTP 400.
- VIIRS S-NPP NRT stops at 2026-11-02; NOAA-20 and NOAA-21 are current.
- The quoted "98% precision" is below the 98.3% positive base rate of the labelled set.
  Report recall + industrial-FP rejection instead (AUDIT § 3, SPEC § 6).
- Deployed weights 0.90/0.10/0.10 reject only 1.6% of known industrial FPs at Active Alert.
  A ≥3-prior-month persistence penalty takes that to ~92% for about 1 point of recall.
- `AB_SK_BBOX` in `backend/` excludes Saskatchewan (`lon_max=-110`).
- Confidence parsing must use exact matches (`'l' in 'nominal'` bug).
- `seed_demo_data.py` must run from the repo root.
- `demo_data/` is real FIRMS data for Aug 10–17 2025. The seeder adds 6 synthetic rows; the v1 replay drops them.

## Layout today
`backend/` Flask + SQLite (demo lineage) · `frontend/fire-map-frontend/` CRA + Leaflet ·
`analysis/` NFDB validation (labelled set: `analysis/data/labeled_dataset.csv.gz`) ·
`legacy/dev-live-backend/` the only copy of live ingestion · `docs/` audit, spec, brand, reports.
Target layout is SPEC § 4.

## Brand
Colours `#a02019` deep red, `#dc452a` red-orange, `#ffecc8` sandy cream, `#b8b4b4` grey.
Font Telegraf (800 for headings). Manual: `docs/brand/FireWatch-Brand-Manual.pdf`.
Tone: confident, informative, reassuring.

## Conventions
- Never commit `.env`, `*.db`, `.claude/`, or `analysis/data/raw/` (git-ignored).
- Python 3.11+ for the pipeline; Node 20+ for the web app.
- Keep the score explainable: every number on screen must trace to a sensor contribution.
