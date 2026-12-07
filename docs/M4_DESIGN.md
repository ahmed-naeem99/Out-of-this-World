# M4 design: season history

Milestone 4 of `docs/V2_PLAN.md`. Status: in progress (2026-12-07).

## Why
The live map keeps 8 days of detections, so a fire disappears a week after it goes out.
Season history keeps one summary per fire for the whole year, so you can see the season
at a glance and still share a link to a fire weeks later.

## What a user sees
- **This season** (from the Past fires menu):
  - totals for the year: fires, Confirmed fires, and pixel area burned
  - fires per week (bars split by tier)
  - fires by province
  - the largest fires by pixel area

  Clicking a fire flies the map to it and opens a summary card.
- **The season map:** while the season view is open, every fire of the year shows as a
  dot coloured by its highest tier.
- **Season fire card:**
  - first and last seen, highest tier and score, detections, and peak fire power
  - pixel area and nearest community
  - the official record when matched
  - "Show live details" if the fire is still in the 8-day window
  - a shareable link (`?view=season&sfire=<id>`)

## Data (pipeline, `firewatch/season.py`)
- `data-store/season.json` holds the running season. It is saved on the `data` branch like
  the other state files.
- **Each run:**
  - Every visible event (tier 1 to 3) updates its season fire.
  - **Same fire, new ID:** a live event's ID comes from its first detection, so it changes
    when that detection leaves the 8-day window. An event joins an existing season fire
    when either:
    1. it has the fire's current live ID, or
    2. the boxes around the two fires come within 2 km of each other, and the event's
       first detection came no more than 36 h after the season fire was last seen. This
       mirrors the 1.5 km / 36 h continuity rule.
  - **Fields kept per fire:** first_seen (the earliest), last_seen (the latest),
    tier/score/frp (the highest), n_det and area (the highest, since an 8-day count
    understates long fires), the latest position, bbox (the union), place, record, and the
    current live ID.
- **Year rollover:** on the first run of a new year (UTC), the finished season is kept as
  `season-<year>.json` and a new one starts.
- **Published:**
  - `data/season/<year>.json`: compact columns, the same style as `latest.json`
  - `data/season/index.json`: the list of years
- **Size:** only visible fires are kept, at about 150 bytes each gzipped. A heavy season
  (10–20k fires) stays a few MB raw and under 1 MB gzipped. It loads only when the
  season view opens.

## Honesty
- Area is satellite pixels with fire, not a mapped perimeter. The UI says so, as the fire
  panel already does.
- Season tracking started on 2026-11-28, so 2026 is partial. The view says "since Nov 28,
  2026".

## Tests
- Pipeline: linking across ID changes, gaps and distance, max/min field rules, ignoring
  tier 0, rollover, the published schema, and run_live writing and keeping the files.
- Web: season data decoding, totals and weekly bins, the list and card, URL state, and
  an e2e test that opens the season view.
