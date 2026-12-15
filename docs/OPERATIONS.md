# Running FireWatch

## How the site updates

`.github/workflows/deploy.yml` fetches NASA FIRMS, rescores everything, rebuilds the site
and publishes it to GitHub Pages. It runs:

- on GitHub's schedule at minutes 7, 22, 37 and 52 of each hour
- on every push to `main`
- whenever it is triggered by hand or by an external cron (below)

An open browser tab checks for a new run every 2 minutes, and when the tab regains focus.
It downloads the data only when a new run has been published. Requests carry a
cache-busting query string, so the 10-minute GitHub Pages cache never serves stale data.

### Make the refresh reliable: add an external trigger (recommended, free)

GitHub's scheduler is best-effort: it can delay or skip scheduled runs, especially on
quiet repositories and at the top of the hour. On 2026-11-28 it did not fire at all in
the first hours after launch. A free external cron fixes this:

1. GitHub → Settings → Developer settings → Fine-grained personal access tokens →
   **Generate new token**. Repository access: only `Out-of-this-World`. Permissions:
   **Actions: Read and write**. Expiry: one year.
2. Create a free account at https://cron-job.org and add a job:
   - URL: `https://api.github.com/repos/ahmed-naeem99/Out-of-this-World/actions/workflows/deploy.yml/dispatches`
   - Method: `POST`, every 15 minutes
   - Headers: `Authorization: Bearer <token>`, `Accept: application/vnd.github+json`
   - Body: `{"ref":"main"}`
3. The job should return `204`. Runs then appear under Actions as `workflow_dispatch`.

The deploy workflow has `concurrency: deploy`, so overlapping triggers queue rather than
collide.

### What the `data` branch holds

Each run restores every file on the orphan `data` branch into `data-store/` and saves the
folder back as one commit:

| File | What it is |
|---|---|
| `detections.csv.gz` | the rolling 8-day detection store |
| `wind.json` | the wind grid, refreshed at most every 3 hours (Open-Meteo free tier) |
| `sensors.json` | when each satellite feed last delivered a Canadian detection |
| `season.json` | this year's season history, one summary per fire (`docs/M4_DESIGN.md`) |
| `season-<year>.json` | finished seasons, kept and republished every run |
| `meta.json` | a copy of the last run's metadata, for inspection |

A feed with no detections for 7 days shows as "No data for 7+ days" in the status pill
(for example VIIRS S-NPP since 2026-11-02). That means NASA, not FireWatch.

### Is it working?

- The status pill shows "Live, Updated N min ago". It turns to **Data delayed** after 3 hours.
- Each deploy ends with a `smoke` job that checks how old the published data is. It warns past one hour and fails (sending an email) past six. GitHub Pages sometimes reports a deploy as successful but keeps serving the old copy for hours, so a one-hour failure limit sent an email every 15 minutes.
- `gh run list --workflow deploy.yml` lists recent runs and their trigger.

## Accounts and email alerts (M1)

Design: `docs/M1_DESIGN.md`. Until this is configured, the site hides "Email alerts" and the
`alerts` job is skipped.

One-time setup:
1. **Supabase project** (free): `supabase login`, then create a project in the dashboard
   (region: Canada Central). Link it and push the schema:
   `supabase link --project-ref <ref>` and `supabase db push`
   (applies `supabase/migrations/`).
2. **Auth → Email:**
   - Turn on email OTP.
   - Set the "Magic Link" email template body to include `{{ .Token }}`, so it sends a
     6-digit code, not a link.
   - Set the Site URL to the live site.
3. **Auth → SMTP** (custom SMTP through Resend; Supabase's built-in mail allows only a few per hour):
   - host `smtp.resend.com`, port `465`, user `resend`
   - password: the Resend API key
   - sender `onboarding@resend.dev` (until the domain is verified)
4. **GitHub → Settings → Secrets and variables → Actions:**

   | Kind | Name | Value |
   |---|---|---|
   | Variable | `SUPABASE_URL` | Project URL (public) |
   | Variable | `SUPABASE_ANON_KEY` | anon key (public by design) |
   | Variable | `ALERTS_ALLOWLIST` | your own email; only allowlisted addresses get mail |
   | Variable | `ALERTS_FROM` | optional; default `FireWatch <onboarding@resend.dev>` |
   | Variable | `ALERTS_DRY_RUN` | `1` to log without sending |
   | Secret | `SUPABASE_SERVICE_ROLE_KEY` | service-role key (never in the browser) |
   | Secret | `RESEND_API_KEY` | Resend API key |

5. Locally, the same names go in the root `.env` (`VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY` in `web/.env.local` for `npm run dev`).
   Test with `firewatch alerts --dry-run`.

**Going public** (once the domain is verified in Resend): set `ALERTS_FROM` and the SMTP
sender to an address on the domain, then delete `ALERTS_ALLOWLIST`.

## Secrets

`NASA_FIRMS_API_KEY` (repository secret). Locally, put it in a root `.env` (git-ignored).
"Invalid MAP_KEY" in a failed run means the secret needs replacing.

## Dependencies

- `pipeline/requirements.txt` and `requirements-dev.txt` pin exact versions. CI and the
  scheduled deploy install those, so a new upstream release never changes the live site
  by itself. `pyproject.toml` keeps the version ranges.
- Dependabot (`.github/dependabot.yml`) opens upgrade PRs every Monday for Python, npm and
  GitHub Actions. Merge one only when CI is green.
- To refresh the pins by hand: upgrade in `pipeline/.venv`, run the tests, then write the
  new versions into the requirements files.

## Yearly maintenance

| Task | Command |
|---|---|
| Rebuild the heat-source mask | download the archives (analysis/README.md), then `pipeline/.venv/bin/firewatch mask analysis/data/raw/firms_country/viirs-snpp_20*_*.csv` |
| Re-check the scoring | `pipeline/.venv/bin/python analysis/retune_weights.py` (and keep `tests/test_validation_regression.py` green) |

## Adding a past fire

1. Download that year's FIRMS country archives (analysis/README.md).
2. Add an entry to `REPLAYS` in `analysis/build_replays.py`: id, title, one-sentence
   summary, `window_end`, `days`, bounding box, a peak hour for the wind field, and the
   archive files per sensor.
3. Run `pipeline/.venv/bin/python analysis/build_replays.py`. This writes
   `data/replays/<id>/` and the index.
4. Keep the box tight. The replay JSON should stay under about 600 KB gzipped (the NWT
   2023 week is about 490 KB).

## External services the browser calls

All are free and need no key. Each degrades gracefully: the panel says "unavailable" and
the rest of the app keeps working.

| Feature | Service |
|---|---|
| Basemaps | OpenFreeMap (OpenStreetMap data), Esri World Imagery |
| Weather at a fire; past weather | Open-Meteo forecast and ERA5 archive APIs |
| Smoke at a fire | Open-Meteo air quality (CAMS) |
| Fire danger and fuel type | CWFIS GeoServer, Natural Resources Canada |
| Smoke forecast and radar layers | Environment and Climate Change Canada GeoMet |
| Live and past satellite imagery | NASA GIBS (GOES GeoColor, VIIRS true colour) |

The pipeline itself calls NASA FIRMS (key) and Open-Meteo (the wind grid, at most every
3 hours, to stay inside the free tier).
