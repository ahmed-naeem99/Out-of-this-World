# analysis/

Offline validation of the scoring algorithm against NFDB ground truth (AB/SK, 2015-2023).
Not part of the deployed app.

| File | Purpose |
|---|---|
| `build_dataset.py` | FIRMS archive + NFDB perimeters -> labelled clusters |
| `evaluate_algorithm.py` | Precision/recall of a weight set |
| `optimize_weights.py` | Grid search over sensor weights |
| `visualize_labels.py`, `generate_wbnp_report.py` | Plots and the PDF in `docs/reports/` |
| `data/labeled_dataset.csv.gz` | 715,552 labelled clusters (pandas reads it directly) |

`data/raw/` is git-ignored. `build_dataset.py` needs `NFDB_point_20240613.txt` there
(CWFIS National Fire Database, https://cwfis.cfs.nrcan.gc.ca/datamart) plus the FIRMS
archive zips and `NFDB_poly.zip` in `analysis_data/`.

Read `docs/AUDIT.md` section 3 before quoting any precision number from here.
