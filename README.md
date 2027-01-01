# FireWatch

Validated wildfire alerts for Canada from NASA satellite data, refreshed every 15 minutes.

NASA FIRMS publishes thousands of thermal detections a day from VIIRS, MODIS, Landsat and
GOES. Many are gas flares, plants and other hot surfaces. FireWatch clusters detections
that agree across satellites, scores each cluster with a formula you can read, reduces the
score at known persistent heat sources, and puts the result on a map you can play back in
time: fires glow by age, grow ring by ring, and show where they are heading. Click a fire
for its official record, growth, the weather and smoke forecast there, and the nearest
communities. Past fires (Fort McMurray 2016, NWT 2023) replay with the same tools.

**Live site:** https://ahmed-naeem99.github.io/Out-of-this-World/

- **[Project status and handoff](docs/STATUS.md)**: what's live, accounts, secrets (names), decisions, next steps
- [How to use it](docs/QUICKSTART.md)
- [How good the scoring is](docs/VALIDATION.md): on held-out 2021–23 data it keeps 92%
  of confirmed fires on the map and removes 98% of known industrial heat sources
- [Specification](docs/SPEC.md) (§ 14: v1.1) · [v2 plan](docs/V2_PLAN.md) · [Email alerts design](docs/M1_DESIGN.md) · [Season history design](docs/M4_DESIGN.md) · [Operations](docs/OPERATIONS.md) · [2026-11-28 audit of the previous version](docs/AUDIT.md)

## How it works

```
GitHub Actions, every 15 min                   GitHub Pages (static)
 pipeline/ (Python)                             web/ (React + MapLibre)
  1. fetch NASA FIRMS for Canada (6 products)    loads data/live/latest.json
  2. merge into an 8-day store (`data` branch)   filters by time / tier / area in the
  3. cluster in space and time (KD-tree)         browser, so nothing waits on a server
  4. score + heat-source penalty
  5. write compact JSON  ─────────────────────▶
```

No server and no database: it costs nothing to run and never has a cold start.

## Repository

| Path | What |
|---|---|
| `pipeline/` | `firewatch` Python package: FIRMS client, clustering, scoring, export, CLI |
| `web/` | Vite + React + TypeScript + MapLibre app |
| `data/` | Past-fire replays, Canada outline, heat-source mask, place names (see `data/README.md`) |
| `analysis/` | Offline validation against the CWFIS National Fire Database |
| `docs/` | Spec, audit, validation, user guide, brand manual |
| `.github/workflows/` | `ci.yml` (tests on every PR), `deploy.yml` (15-minute data refresh + deploy) |

## Run it locally

Needs Python 3.11+ and Node 22+.

```bash
# 1. pipeline
cd pipeline
python3 -m venv .venv && .venv/bin/pip install -e '.[dev]'
cd ..
pipeline/.venv/bin/firewatch replay --out web/public/data   # past fires, no key needed
echo "NASA_FIRMS_API_KEY=your_key" > .env                  # free key: firms.modaps.eosdis.nasa.gov/api/map_key
pipeline/.venv/bin/firewatch live --out web/public/data    # current data

# 2. web
cd web
npm install
npm run dev            # http://localhost:5173
```

## Tests

```bash
cd pipeline && .venv/bin/pytest                  # validation tests need the FIRMS archive (analysis/README.md)
cd web && npm test                                # unit + component tests
cd web && npm run build && npx playwright test    # end-to-end, desktop and mobile
```

## Maintenance

- **Reliable refresh:** GitHub's scheduler is best-effort. Add the free external trigger
  described in [docs/OPERATIONS.md](docs/OPERATIONS.md).
- **Heat-source mask:** rebuild once a year from the FIRMS country archives with
  `firewatch mask analysis/data/raw/firms_country/*.csv` (see `analysis/README.md`).
- **NASA key:** stored as the `NASA_FIRMS_API_KEY` repository secret. If the deploy
  workflow fails with "Invalid MAP_KEY", replace the secret.
- **If the deploy workflow goes red** with "Invalid day range", NASA changed its API
  limits. Update `max_days` in `pipeline/firewatch/sensors.py`.

## Data and credits

NASA FIRMS and GIBS (public domain) · CWFIS / National Fire Database (Natural Resources
Canada) · Environment and Climate Change Canada GeoMet · Open-Meteo (CC BY 4.0) ·
GeoNames (CC BY 4.0) · Natural Earth · basemaps © OpenFreeMap, OpenMapTiles,
OpenStreetMap contributors · imagery © Esri.
