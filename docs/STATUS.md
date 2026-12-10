# FireWatch: project status and handoff

Last updated 2026-12-09. Read this first when picking the project back up. It records
what is live, where everything is, what was decided, and what is next. Details live in
the docs it links to.

**Live:** https://ahmed-naeem99.github.io/Out-of-this-World/
**Repo:** `ahmed-naeem99/Out-of-this-World` (branch `main`; the orphan `data` branch holds pipeline state)

## 1. What is live

| Version | What it added | Docs |
|---|---|---|
| v1 (2026-11-28) | Rebuilt pipeline and map; explainable score with a heat-source penalty; static hosting on GitHub Pages | `SPEC.md`, `VALIDATION.md`, `AUDIT.md` |
| v1.1 (2026-11-29) | Canada-only coverage; timeline playback; fire panel (record, growth, weather, smoke, nearby); map layers; 6 h/12 h ranges; past fires (Fort McMurray 2016, NWT 2023) | `SPEC.md` § 14 |
| v2 M0 (2026-11-29) | Pinned Python deps plus Dependabot; wind/sensor state persisted; heat sources faded in raw view; offline-feed status | `V2_PLAN.md` |
| UI pass (2026-11-29) | 21st.dev patterns: sliding segmented thumbs, timeline playhead and readout, layer switches | `web/.21st/design.json` |
| React 19 (2026-11-29) | Upgrade; fixed two source-switch races | |
| v2 M1 (2026-11-30) | Email sign-in (6-digit code), saved places, alert emails (instant or daily digest), one-click unsubscribe, delete account | `M1_DESIGN.md` |
| v2 M4 (2026-12-07) | "This season": every fire of the year after it leaves the 8-day map | `M4_DESIGN.md` |
| v2 M5 (2026-12-09) | Accessibility (axe clean, Lighthouse a11y 100) and performance (account code lazy-loaded) | `V2_PLAN.md` M5 |

**Tests** (all green on `main`):
- pipeline 197, plus 5 slow archive tests that need the FIRMS archives
- web unit 122
- e2e 20 (desktop and mobile, including 3 axe accessibility tests)

## 2. How it runs
- `.github/workflows/deploy.yml` does each update:
  1. restore `data-store/` from the `data` branch
  2. fetch FIRMS and score
  3. update the season
  4. save `data-store/` back to `data`
  5. build and deploy to Pages
  6. send email alerts (after the deploy)
  7. smoke-check freshness
- **Triggers:**
  - The **cron-job.org** job POSTs `workflow_dispatch` every 15 minutes. This is the
    reliable trigger. GitHub's own schedule (`7,22,37,52 * * * *`) is best-effort: it ran
    only twice in 14 h at launch.
  - Every push to `main` also deploys. A merge push once failed to trigger, and the
    cron job covered it within 15 minutes.
- **The `data` branch** holds:
  - `detections.csv.gz` (8-day store)
  - `wind.json` (3 h cache)
  - `sensors.json` (feed last-seen times)
  - `season.json` (this year's fires), plus `season-<year>.json` for finished years
  - `meta.json`
- Health over 2026-12-01 to 12-09: 100 of the last 100 runs succeeded.

## 3. Accounts and services

| Service | What for | Account / notes |
|---|---|---|
| GitHub (Pages, Actions) | Hosting, pipeline, CI | `ahmed-naeem99` |
| cron-job.org | 15-minute `workflow_dispatch` trigger | Ahmed's account. Uses a fine-grained PAT (Actions read/write, this repo only) that **expires about Nov 2027**. API header `X-GitHub-Api-Version: 2022-11-28` sunsets **2028-03-10**; update both together. |
| NASA FIRMS | Detections (MAP_KEY) | Key rotated in Nov 2026. The old leaked key should be revoked at NASA if not done. |
| Supabase | Auth (email codes) and Postgres for saved places | Project `firewatch`, ref `xjlgjrvlrgajjnybwjco`, region ca-central-1, in **ahmed-naeem99's Org** (not the azmatalvi42 org). Schema in `supabase/migrations/`; auth settings and email template in `supabase/config.toml` (apply with `supabase config push`). |
| Resend | Sign-in codes (via Supabase SMTP) and alert emails | Free tier (100/day, 3,000/month). Sender `onboarding@resend.dev` only delivers to the Resend account owner until a domain is verified. |
| Open-Meteo, CWFIS, ECCC GeoMet, NASA GIBS, OpenFreeMap | Weather, danger/fuel, smoke and radar, imagery, basemaps | Keyless and free; see `OPERATIONS.md` |
| 21st.dev | UI component patterns | Ahmed logged in with the CLI (free tier: 2 code retrievals a day, AI generation off) |

**Where secrets are.** Names only; never commit values.
- **GitHub repo secrets:** `NASA_FIRMS_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`
- **GitHub repo variables:** `SUPABASE_URL`, `SUPABASE_ANON_KEY` (both public by design), `ALERTS_ALLOWLIST`
  (the email of the first saved place's owner). Optional: `ALERTS_FROM`, `ALERTS_DRY_RUN`.
- **Local root `.env`** (git-ignored): `NASA_FIRMS_API_KEY`, `RESEND_API_KEY`, `SUPABASE_DB_PASSWORD`,
  `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- **Local `web/.env.local`** (git-ignored): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`

**Users today:** 2 real accounts (gmail.com, torontomu.ca) and 1 saved place (daily digest,
50 km radius). The first real digest email went out the week of 2026-12-01.

## 4. Decisions on record
- Public portfolio/demo; free hosting only; no server (static site plus Actions plus Supabase).
- **Scoring:**
  - Cautious weights 0.60/0.20/0.05 (VIIRS/MODIS/Landsat) plus a ×0.4 heat-source penalty.
  - Keep it explainable.
  - Never score multi-day merged events; it fails the winter false-positive regression.
- Coverage is clipped to Canada, and place labels use Canadian communities only.
- The Aug 2025 replay was removed (Ahmed's request).
- **v2:**
  - Supabase plus Resend.
  - **Wait for the co-founder's domain** before sending alerts to the public.
  - Order: M0, M1, M4, M5 (done); M2 and M3 in fire season.
  - French is not a priority.
  - Keep the tier name "Confirmed fire".
- Dependabot skips major React and TypeScript bumps. TypeScript 7 waits for
  typescript-eslint support.
- Merging needs an explicit "merge" from Ahmed. Claude Code's auto mode blocks merges without it.

## 5. What is next

### Blocked on the co-founder's domain: make alerts public
1. GitHub → Settings → Pages → Custom domain. Add the DNS records GitHub shows.
2. Resend → Domains → add the domain. Add its DNS records (SPF/DKIM).
3. Set the `ALERTS_FROM` variable to an address on the domain. Update the SMTP sender in
   `supabase/config.toml` (`admin_email`), then run `supabase config push`.
4. Update `site_url` in `supabase/config.toml` and the `--site` default in
   `pipeline/firewatch/cli.py` to the new domain.
5. Delete the `ALERTS_ALLOWLIST` variable.
6. Test: sign up with a fresh address, save a place, and check `firewatch alerts --dry-run`.

### Fire season (April to May 2027)
- **M2:** agency matching from CWFIS active fires, "Reported by agency" labels, and
  lead-time stats.
- **M3:** early GOES signal, validated before it affects tiers.

### Optional ideas, not started
- Social preview images for fire links.
- A third past fire (Quebec 2023 or Lytton 2021).
- French.
- "Fire changed level" emails.

### Housekeeping
- Merge Dependabot PRs when green (Mondays).
- About Nov 2027: renew the cron-job.org PAT and update the API version header.
- Every year: rebuild the heat-source mask and re-check the scoring (`OPERATIONS.md`).

## 6. Known quirks
- `supabase login` cannot run in Claude Code's `!` prompt (no TTY). Run it in a normal
  terminal.
- VIIRS S-NPP NRT has sent nothing since 2026-11-02. The status pill shows "No data for 7+ days".
- Mobile Lighthouse performance (about 40) mostly reflects software WebGL in its headless
  browser. A GPU-backed run blocked the main thread for about 35 ms.
- Late-autumn "Confirmed fires" in BC/AB are likely managed or slash burns. The heat is
  real; agency matching (M2) will tell them apart.
- `FireWatch-backup-2026-11-28/` in the repo root is an untracked local folder, not part of
  the repo. Don't commit it.

## 7. Picking it back up
```bash
git pull
pipeline/.venv/bin/pytest -q -m "not slow"            # pipeline
cd web && npm ci && npx vitest run                     # web unit
pipeline/.venv/bin/firewatch replay --out web/public/data && npm run build && npx playwright test
gh run list --workflow deploy.yml --limit 5            # is the site updating?
```
To run the site locally with real data and accounts:
1. Copy `data/live/*` and `data/season/*` from the live site into `web/public/data/`.
2. Run `npm run dev`. It uses `web/.env.local`.
