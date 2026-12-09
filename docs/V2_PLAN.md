# FireWatch v2 plan (decisions recorded)

Written 2026-11-29, after v1.1 shipped and the external refresh trigger went live.
Part 1 is an audit of what runs today. Part 2 proposes v2. Part 3 lists the decisions
needed before building.

---

## Part 1: Audit of v1.1

Measured on the live site and repo on 2026-11-29.

### Healthy
- Deploy takes about 80 s end to end (build 58 s, deploy 9 s, smoke 4 s).
- The live payload is 44 KB gzipped for 202 events and 1,933 raw detections.
- The external trigger works: the 17:41 UTC dispatch published data 30 s after it started.
- 165 pipeline, 84 web unit and 16 end-to-end tests pass in CI.

### Findings, most important first

| # | Area | Finding | Fix |
|---|---|---|---|
| 1 | Reliability | **GitHub's schedule ran only twice in 14 hours** (03:04 and 12:33 UTC). Without the external trigger the site would have been up to 9 h stale. | Done: cron-job.org triggers every 15 min. Its token expires in about a year. |
| 2 | Reliability | **Python dependencies are unpinned** (`pandas>=2.1`, `numpy>=1.26`, …) and installed fresh every 15 minutes. A new major release can break the live site with no code change. | Lock file plus Dependabot weekly PRs (pip, npm, actions) gated by CI. |
| 3 | Reliability | GitHub marks REST API version `2022-11-28` (used by the trigger) as deprecated, with sunset on 2028-03-10. | Switch the header when the token is renewed. |
| 4 | Data meaning | **Late-November "Confirmed fires" in the BC interior**, for example 29 km NE of Princeton (score 100, 223 detections). The heat is real, but the season and place suggest slash-pile or other managed burning, not wildfire. This is a hypothesis we have not checked. The label "Confirmed fire" reads as "wildfire". | Agency matching in season. Off season, add a "may be a managed burn" note. Possibly rename the tier "Confirmed heat". |
| 5 | Data meaning | Landsat is 56% of raw detections (1,077 of 1,933). Its 92 Landsat-only events all score below 40, mostly persistent industrial heat. The raw view is noisy. | In raw view, dim detections that sit in the heat-source mask. |
| 6 | Data | GOES detections are fetched (53 rows) but not used in scoring or on the map. | v2 Milestone 3. |
| 7 | Data | VIIRS S-NPP has returned nothing since 2026-11-02. The status pill shows it as "empty" on every run, which looks like our fault. | Show "offline at NASA" when a sensor has been empty for 7+ days. |
| 8 | Data | Live agency records wait for CWFIS's in-season active-fire list (expected around April 2027). | v2 Milestone 2. |
| 9 | Web | Source maps (2.8 MB) are published to Pages. They are harmless but unneeded. | `sourcemap: 'hidden'`, or turn them off. |
| 10 | Web | `MapView.tsx` is 495 lines and will grow with each layer. | Split it into hooks per layer group before v2 map work. |
| 11 | Security | The FIRMS key that leaked in the old git history should be revoked at NASA if it hasn't been. | Revoke it at firms.modaps.eosdis.nasa.gov. |

---

## Part 2: v2 proposal

**Goal:** make FireWatch useful to someone who lives near a fire, not only impressive to
look at. Keep it free, static-first and explainable.

### Milestone 0: Hardening (about 1 day)
Findings 2, 5, 7, 9 and 10.

Done on 2026-11-29:
- Pinned Python versions, with Dependabot for pip, npm and actions. CI now runs Python 3.14.
- Raw view fades detections inside the heat-source mask (`raw.m` in the payload) and
  explains it in the legend.
- Feeds silent for 7+ days are reported "No data for 7+ days" (`sensors.json` state).
- Source maps are no longer published.
- The map component is split into `web/src/map/{style,overlays,geojson}.ts`.
- **Found during M0:** the 3-hour wind cache was never saved between CI runs, so every run
  refetched the wind grid. Fixed by saving the whole store folder on the `data` branch.
- Layout fixes: the legend no longer sits under the left panel, and the replay banner
  no longer starts behind it.

### Milestone 1: Accounts and email alerts (about 4–5 days)
Your one-time-code idea. Technical design: `docs/M1_DESIGN.md`.

Status (2026-11-29): code complete on branch `m1-alerts`, with pipeline, database
migration, web UI and tests. It waits on the Supabase project and Resend key (setup in
`docs/OPERATIONS.md`) and a live end-to-end test to the owner's address.

- **Sign in with email:** type your email, get a 6-digit code, done. No passwords.
- **Saved places:** a province, a drawn box, or a radius around a point ("50 km around my
  cabin"), each with the tiers you care about.
- **Alerts:** an email when a new Confirmed or Active fire appears in a saved place, or
  when a fire inside it grows past a threshold. Instant or daily digest. Every email has
  a one-click unsubscribe.
- **Privacy:** only the email and saved places are stored. "Delete my account" removes
  everything. No tracking.

**Architecture (recommended):**
- Keep the static site on Pages.
- Add **Supabase** (free tier): built-in email one-time codes, Postgres with row-level
  security so each user sees only their own places.
- Add **Resend** (free tier: 3,000 emails/month, 100/day) to send codes and alerts.
- After each scoring run, the pipeline in Actions checks new events against saved
  places and sends alerts.
- No server to run. The 15-minute run also keeps Supabase from pausing.

**Blocker: sending email to anyone needs a domain we control.** Resend, like every
sender, only delivers to arbitrary addresses from a verified domain. This milestone
needs either your co-founder's domain or a cheap new one (about $12/year).

### Milestone 2: Live agency truth (about 3 days, needs the fire season)
- Match each fire to CWFIS's active-fire list: agency name, size and stage of control
  (out of control, being held, under control).
- Mark each fire "Reported by agency" or "Not yet reported".
- **Lead time:** how long before the agency report FireWatch flagged the fire. A weekly
  job writes recall against agency fires and median lead time to a public validation page.
  This gives an honest, measured strength figure for the portfolio.
- Off season, show a "may be a managed burn" note (finding 4).

### Milestone 3: Earlier signal from GOES (about 3–4 days plus validation)
- GOES geostationary satellites scan every 10 minutes, coarse (2 km). Polar satellites
  are sharper but pass only a few times a day.
- Add an **"Early signal"** marker: GOES-only heat not yet seen by a polar satellite.
- Keep it separate from the validated score until it has been validated the same way
  (`analysis/retune_weights.py`), so the tiers stay honest.
- Measure FIRMS's real delivery delay for GOES before promising "earlier".

### Milestone 4: Season history (about 3 days)
Design: `docs/M4_DESIGN.md`. Status (2026-12-07): built on branch `m4-season`.
- Keep a small summary per fire for the whole season (beyond today's 8-day window) on the
  `data` branch.
- **This season** view: fires and pixel area per province over time, biggest fires, and a
  permanent page per fire that you can share after it goes out.

### Milestone 5: Polish (about 2–3 days)
Status (2026-12-09): accessibility and performance pass done on branch `m5-polish`. The
custom domain waits for the co-founder's access.

- **Accessibility:** axe (WCAG 2.1 AA plus best practice) is clean on every main view, and
  `web/e2e/a11y.spec.ts` keeps it that way. Lighthouse accessibility is 100 on mobile and
  desktop.
  - Fixed: the mobile Email alerts button had no name.
  - Fixed: the status pill's and season list's names didn't match their visible text
    (WCAG 2.5.3).
  - Fixed: tier labels were white on orange or amber, contrast 2.4–4.3:1. They're now
    tinted, at 5.5–6:1, on the site and in alert emails.
- **Performance:**
  - The account library (57 KB gzipped) now loads only when Email alerts or an
    unsubscribe link is used.
  - Added a preconnect to the tile server.
  - Desktop Lighthouse with GPU: 85 (LCP 1.2 s, CLS 0).
  - The mobile Lighthouse score (about 40) is dominated by WebGL running in software in
    Lighthouse's headless browser. In a GPU-backed browser at 4× CPU slowdown, main-thread
    blocking measured about 35 ms across 9 fresh runs.
  - What's left for phones is basemap tile weight (OpenFreeMap zoom-2 tiles, about 1.6 MB
    on first load).
- **SEO:** 100. `robots.txt` takes effect once the site has its own domain.
- Custom domain.
- A 21st.dev review pass once logged in.
- Lighthouse and accessibility audit, with fixes.

### Not in v2
- **Spread prediction.** We can't validate it, and a wrong forecast near people is
  harmful.
- **Native apps and push notifications.** Email covers alerts.
- **Paid APIs.**

---

### Planned upgrades (outside the milestones)

Dependabot no longer proposes these as major upgrades on its own (`.github/dependabot.yml`).

| Upgrade | Why it's not automatic | Plan |
|---|---|---|
| **React 18 → 19** (react, react-dom, types) | Must move as one; types changed (`ref` as a prop, stricter JSX namespace); Zustand and Testing Library need compatible versions | One branch: bump all four plus `@testing-library/react`, fix type errors, run unit + e2e. About half a day. Do it before M1, so the sign-in UI is written once on 19. |
| **TypeScript 5.9 → 7** | TS 7 is the native (Go) compiler. `typescript-eslint` 8 doesn't accept it yet (`npm ci` fails with ERESOLVE) | Wait for a `typescript-eslint` release that supports TS 7, then bump both together. Check monthly. |

## Part 3: Decisions (Ahmed, 2026-11-29)

1. **Domain for email alerts:** wait for the co-founder's domain. Milestone 1 is built and
   tested against our own addresses; sending to the public switches on once the domain is
   verified in Resend.
2. **Backend:** Supabase plus Resend, both free tier.
3. **Order:** 0, then 1, then 4. Milestones 2 and 3 when the fire season starts (April–May 2027).
4. **French:** not a priority. Milestone 5 drops it; the string table in Milestone 0 is skipped.
5. **Tier name:** keep "Confirmed fire". The off-season "may be a managed burn" note still applies.
