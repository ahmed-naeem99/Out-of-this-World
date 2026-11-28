# legacy/

Reference only, nothing here is imported or deployed.

`dev-live-backend/` is the live-NASA backend from the old `dev` branch (2026-04-14).
`backend/` came from the `demo` lineage, where `fetch_firms()` was stubbed out, so this
is the only copy of the live FIRMS ingestion and the per-sensor time/distance matcher.
It is kept until the rewrite in `docs/specs/` lands, then deleted.
