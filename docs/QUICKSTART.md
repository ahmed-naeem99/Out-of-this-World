# Using FireWatch

FireWatch shows likely wildfires in Canada, found by NASA satellites and checked against
each other. Live data updates about every 15 minutes, and the page picks up new data on
its own.

## The map

- **Coloured circles are fires.** Dark red is a **Confirmed fire** (score 85–100),
  red-orange an **Active alert** (60–84), amber a **Potential anomaly** (40–59).
  Numbered circles are groups: click one to zoom in.
- **Zoomed out**, a glow shows where fires burn hardest.
- **Zoomed in**, you see each satellite pixel at its real size (375 m for VIIRS),
  coloured by age: white-hot when just seen, cooling to dark red after a few days.
  Pixels from the last 6 hours glow.
- **Rings** around a fire show how far it had spread by the end of each day, oldest
  faint and newest strong. A **dark arrow** shows the direction it is moving.
- **A dark outline on a circle marks a known heat source** (a gas flare, plant or mine
  where satellites see heat year after year). Its score is reduced, but it is still shown.

## The timeline (bottom)

The bars count detections over the time range. Press **Play** to watch the fires grow
pass by pass, or drag across the bars to see the map as it was at any moment.
**Jump to latest** returns to now.

## Clicking a fire

The panel explains the fire:
- **Official record:** the agency fire it matches, with its reported size and cause. For
  past fires this comes from the National Fire Database. Live matching needs the agencies'
  in-season lists.
- **Score:** which satellites saw it and how much each added.
- **Growth:** direction and speed of spread, and a chart of intensity and area per
  satellite pass.
- **Conditions now:** wind (with the next 24 hours), humidity, temperature, today's
  national fire danger, and the fuel type. Past fires show the weather at the time.
- **Smoke forecast here:** fine-particle levels over the next 48 hours.
- **Nearby communities**, with distance and direction from the fire.
- **Copy link to this fire** to share exactly this view.

## The panel on the left

- **Time range:** 6 h, 12 h, 24 h, 3 days or 7 days.
- **Confidence tier:** show or hide each tier. Numbers count fires in your area and range.
- **Area:** pick a province or territory, **Draw on map** (click it, then drag a box),
  or type coordinates (the fields are always open and follow your choice).

## Along the top

- **Live / Updated N min ago:** when NASA data last refreshed. **Data delayed** means
  nothing new for over 3 hours. Click it for each satellite's status.
- **Past fires:** replay real fire weeks, such as Fort McMurray in May 2016 or the
  Northwest Territories in August 2023, with the same tools. **Back to live** returns.
- **Validated fires / Raw detections:** raw shows every heat detection NASA reported,
  before FireWatch checks it.
- **The bell** counts new Confirmed and Active fires in your area since you last opened it.

## This season

Open **Past fires → This season** to see every fire FireWatch has tracked this year,
including ones that went out weeks ago:
- totals (fires, Confirmed fires, pixel area)
- fires by the week they started, and by province
- the largest fires

Click a fire in the list or on the map for its summary: dates, highest score,
detections, peak fire power, and the official record when matched. "Show live details"
opens the full fire panel while the fire is still on the live map (last 8 days).
"Copy link" shares the fire.

Pixel area counts satellite pixels with fire, not a mapped burned area. Tracking started
on Nov 29, 2026, so 2026 is partial.

## Map layers (right side)

Smoke forecast (with its own 48-hour play control), live satellite imagery, fire danger,
burned areas, rain radar and animated wind. Smoke, danger, burned areas and radar are
live only.

## Limits

- NASA publishes detections about **three hours after** each satellite pass. FireWatch
  is a monitoring aid, not an emergency service. In an emergency, follow your provincial
  wildfire agency.
- Satellites can miss fires under thick smoke or cloud, and small fires between passes.
  Areas shown are satellite pixels with fire, not mapped burned area.
- Coverage is Canada only.
