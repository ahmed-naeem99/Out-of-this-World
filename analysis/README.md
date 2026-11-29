# analysis/

Offline validation of the scoring algorithm against NFDB ground truth (AB/SK, 2015-2023).
Not part of the deployed app.

| File | Purpose |
|---|---|
| `build_dataset.py` | FIRMS archive + NFDB perimeters -> labelled clusters |
| `evaluate_algorithm.py` | Precision/recall of a weight set |
| `optimize_weights.py` | Original grid search (superseded: it optimised F1 on a 98%-positive set) |
| `retune_weights.py` | **Current** causal re-validation and weight trade-off (docs/VALIDATION.md) |
| `build_replays.py` | Cuts past-fire weeks out of the archives into `data/replays/` |
| `visualize_labels.py`, `generate_wbnp_report.py` | Plots and the PDF in `docs/reports/` |
| `data/labeled_dataset.csv.gz` | 715,552 labelled clusters (pandas reads it directly) |

`data/raw/` is git-ignored. `build_dataset.py` needs `NFDB_point_20240613.txt` there
(CWFIS National Fire Database, https://cwfis.cfs.nrcan.gc.ca/datamart) plus the FIRMS
archive zips and `NFDB_poly.zip` in `analysis_data/`.

`retune_weights.py` and `firewatch mask` need the FIRMS yearly country archives in
`data/raw/firms_country/` (VIIRS S-NPP, Canada and United States, 2012–2025, ~1 GB):

```bash
cd analysis/data/raw/firms_country
for c in Canada United_States; do for y in $(seq 2012 2025); do
  curl -fO "https://firms.modaps.eosdis.nasa.gov/data/country/viirs-snpp/$y/viirs-snpp_${y}_${c}.csv"
done; done
```

Read `docs/VALIDATION.md` before quoting any number from here.
