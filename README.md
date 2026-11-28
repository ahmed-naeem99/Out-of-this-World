# FireWatch

Near-real-time wildfire detection and validation for Canada. FireWatch ingests raw
thermal-anomaly detections from NASA FIRMS (VIIRS, MODIS, Landsat, GOES), clusters
detections that agree across satellites, and scores each cluster so emergency managers
see a short ranked list of likely fires instead of a noisy wall of pixels.

> **Status (2026-11-28): being rebuilt.** The repository was consolidated and cleaned
> today. The v1 rebuild is specified in [`docs/SPEC.md`](docs/SPEC.md) and awaiting
> review. Read [`docs/AUDIT.md`](docs/AUDIT.md) for what was wrong with the previous
> version (the live NASA ingestion no longer works against the current FIRMS API).

## Repository

| Path | What it is |
|---|---|
| `backend/` | Current Flask API + scoring engine (demo lineage, NASA fetch stubbed out) |
| `frontend/fire-map-frontend/` | Current React + Leaflet map |
| `demo_data/` | Real FIRMS detections, Aug 10–17 2025 (63,103 rows) |
| `analysis/` | Offline validation against the CWFIS National Fire Database |
| `legacy/` | Old live-ingestion backend, reference only until the rebuild |
| `docs/` | Audit, spec, brand manual, validation report |

## Run the current version locally (demo data)

```bash
# backend: run these from the repo root
python3 -m venv backend/venv && source backend/venv/bin/activate
pip install -r backend/requirements.txt
cp backend/.env.example backend/.env   # any key value works in demo mode
python backend/seed_demo_data.py       # must run from the root, or the CSVs are silently skipped
python backend/data_pipeline.py        # scores them -> 332 validated fires (AB only, see AUDIT C2)
cd backend && python server.py         # http://127.0.0.1:5001

# frontend (second terminal)
cd frontend/fire-map-frontend
cp .env.example .env
npm install && npm start        # http://localhost:3000
```

Tests: `cd frontend/fire-map-frontend && CI=true npm test`.

## Data sources

- NASA FIRMS, https://firms.modaps.eosdis.nasa.gov (requires a free MAP_KEY)
- CWFIS National Fire Database, https://cwfis.cfs.nrcan.gc.ca/datamart
