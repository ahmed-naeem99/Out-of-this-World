# data/

| File | What | Source / licence |
|---|---|---|
| `replays/<id>/` | Past-fire weeks: per-sensor detections (gzipped CSV), matching National Fire Database records (`nfdb.csv`), peak-hour wind (`wind.json`); `replays/index.json` lists them | NASA FIRMS archive (public domain); CWFIS NFDB (Open Government Licence – Canada); Open-Meteo ERA5 (CC BY 4.0) |
| `canada.geojson` | Canada outline used to clip coverage | Natural Earth 1:50m (public domain) |
| `static_sources.json` | Persistent heat-source mask (0.02° cells). Rebuild yearly with `firewatch mask` | Derived from NASA FIRMS VIIRS S-NPP archive 2012–2025 |
| `places.csv` | Canadian places, plus US places of 5,000+ people in the coverage box, for "12 km NW of …" labels | [GeoNames](https://www.geonames.org) cities500, CC BY 4.0 |
