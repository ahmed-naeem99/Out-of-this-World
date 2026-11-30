"""Command line: `firewatch live | replay | mask | alerts`."""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from .static_mask import StaticMask


def _load_dotenv(path: Path) -> None:
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip("'\""))


def _mask(path: str | None) -> StaticMask:
    if not path or not Path(path).exists():
        print(
            f"warning: no static mask at {path}; persistent heat sources will not be penalised",
            file=sys.stderr,
        )
        return StaticMask.empty()
    return StaticMask.from_json(json.loads(Path(path).read_text()))


def _places(path: str | None):
    from .places import Places

    if not path or not Path(path).exists():
        return None
    return Places.from_csv(Path(path))


def _region(path: str | None):
    from .region import Region

    if not path or not Path(path).exists():
        print(
            f"warning: no region file at {path}; detections outside Canada will be kept",
            file=sys.stderr,
        )
        return None
    return Region.from_geojson(Path(path))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="firewatch")
    sub = ap.add_subparsers(dest="cmd", required=True)

    live = sub.add_parser("live", help="fetch FIRMS, update the store, write live JSON")
    live.add_argument("--store", default="data-store/detections.csv.gz")
    live.add_argument("--out", default="web/public/data")
    live.add_argument("--mask", default="data/static_sources.json")
    live.add_argument("--places", default="data/places.csv")
    live.add_argument("--region", default="data/canada.geojson")

    rep = sub.add_parser(
        "replay", help="score the historic replays listed in data/replays/index.json"
    )
    rep.add_argument("--src", default="data/replays")
    rep.add_argument("--out", default="web/public/data")
    rep.add_argument("--mask", default="data/static_sources.json")
    rep.add_argument("--places", default="data/places.csv")
    rep.add_argument("--region", default="data/canada.geojson")

    mk = sub.add_parser(
        "mask", help="build the persistent heat-source mask from FIRMS country archives"
    )
    mk.add_argument("archives", nargs="+", help="FIRMS yearly country CSVs")
    mk.add_argument("--out", default="data/static_sources.json")
    mk.add_argument("--min-years", type=int, default=3)
    mk.add_argument("--min-months", type=int, default=4)
    mk.add_argument("--dilate", type=int, default=1)

    al = sub.add_parser("alerts", help="email saved places about new fires (docs/M1_DESIGN.md)")
    al.add_argument("--payload", default="web/public/data/live/latest.json")
    al.add_argument("--site", default="https://ahmed-naeem99.github.io/Out-of-this-World/")
    al.add_argument("--dry-run", action="store_true", help="log what would be sent; send nothing")

    args = ap.parse_args(argv)

    if args.cmd == "live":
        from .firms import FirmsClient
        from .pipeline import run_live

        _load_dotenv(Path(".env"))
        key = os.environ.get("NASA_FIRMS_API_KEY") or os.environ.get("FIRMS_MAP_KEY")
        if not key:
            print("error: set NASA_FIRMS_API_KEY", file=sys.stderr)
            return 2
        meta = run_live(
            FirmsClient(key),
            Path(args.store),
            Path(args.out),
            _mask(args.mask),
            places=_places(args.places),
            region=_region(args.region),
        )
        print(json.dumps({k: meta[k] for k in ("generated_at", "events")}))
        for s in meta["sensors"]:
            print(f"  {s['id']:<18} {s['status']:<6} {s['rows']:>7} rows  {s['error'] or ''}")
        return 0

    if args.cmd == "replay":
        from .pipeline import run_all_replays

        metas = run_all_replays(
            Path(args.src),
            Path(args.out),
            _mask(args.mask),
            _places(args.places),
            _region(args.region),
        )
        for m in metas:
            print(f"  {m['replay']['id']:<22} {m['events']:>5} events  ending {m['generated_at']}")
        return 0

    if args.cmd == "mask":
        from .archive import build_mask_from_archives
        from .pipeline import CANADA_BBOX

        mask = build_mask_from_archives(
            args.archives, args.min_years, args.min_months, args.dilate, bbox=CANADA_BBOX
        )
        Path(args.out).parent.mkdir(parents=True, exist_ok=True)
        Path(args.out).write_text(json.dumps(mask.to_json(), separators=(",", ":")))
        print(f"{len(mask)} cells -> {args.out}")
        return 0
    if args.cmd == "alerts":
        return _alerts(args)
    return 1


def _alerts(args) -> int:
    """Secrets come from the environment only (repo secrets in CI, the root .env locally)."""
    import time

    from . import alerts as A

    _load_dotenv(Path(".env"))
    env = os.environ
    url, service = env.get("SUPABASE_URL"), env.get("SUPABASE_SERVICE_ROLE_KEY")
    resend = env.get("RESEND_API_KEY")
    if not (url and service and resend):
        print(
            "alerts not configured (needs SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "
            "RESEND_API_KEY); skipping"
        )
        return 0
    allow = {a for a in env.get("ALERTS_ALLOWLIST", "").split(",") if a.strip()} or None
    dry = args.dry_run or env.get("ALERTS_DRY_RUN") == "1"
    payload = json.loads(Path(args.payload).read_text())
    summary = A.run_alerts(
        A.fires_from_payload(payload),
        A.SupabaseStore(url, service),
        A.ResendMailer(
            resend, sender=env.get("ALERTS_FROM") or "FireWatch <onboarding@resend.dev>"
        ),
        now=int(time.time()),
        site=args.site,
        allowlist=allow,
        dry_run=dry,
    )
    print(json.dumps(summary))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
