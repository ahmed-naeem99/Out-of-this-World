# M1 design: accounts and email alerts

Technical design for Milestone 1 of `docs/V2_PLAN.md`. Status: in progress (2026-11-29).

## What a user can do
1. **Sign in** with their email and a 6-digit code (Supabase Auth email OTP). No passwords.
2. **Save places** (up to 10):
   - a **box**: the current area (province preset, drawn box or typed coordinates), or
   - a **radius** around a point, 5–300 km ("50 km around my cabin").

   Each place has the tiers to alert on (default Confirmed + Active) and a cadence:
   instant, or a daily digest.
3. **Get an email** when a new fire in a chosen tier appears in a place.
4. **Unsubscribe** a place with one click from any email, without signing in.
5. **Delete the account:** the account, places and send log are removed at once.

Later, not M1: an alert when a fire inside a place grows past a threshold.

## Architecture
```
GitHub Pages (static site)  --supabase-js, anon key-->  Supabase (Auth + Postgres, RLS)
GitHub Actions (every 15 min): score  ->  firewatch alerts  --service role-->  Supabase
                                                       --REST-->  Resend (email)
```
- **No server.** The browser talks to Supabase directly. Row-level security limits each
  user to their own rows.
- **The pipeline sends alerts** after scoring. It reads targets through a function only
  the service role may call.
- **Secrets:**
  - `SUPABASE_SERVICE_ROLE_KEY` and `RESEND_API_KEY` are repo secrets (and the local
    root `.env`), never sent to the browser.
  - The Supabase URL and anon key are public by design. They are built into the site as
    `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
  - Without them the account UI is hidden and the site works as before.

## Database (`supabase/migrations/`)
| Object | Purpose |
|---|---|
| `places` | user_id, name, kind (`bbox` or `radius`), bbox, or centre and radius_km, tiers, cadence, `unsub_token`, created_at. RLS: owner only. At most 10 per user (trigger). |
| `alert_sends` | place_id, user_id, event_id, sent_at; unique (place_id, event_id). Never sends the same fire twice for a place. RLS: owner may read; only the service role writes. |
| `digest_days` | user_id, day; unique. Sends at most one digest per user per day. Service role only. |
| `alert_targets()` | security definer; returns places joined with the user's email. Executable by `service_role` only. |
| `unsubscribe(token)` | security definer, callable by anyone: deletes the place with that token. The token is a random UUID per place, so it's unguessable. |
| `delete_me()` | security definer: deletes `auth.users` where id = `auth.uid()`; rows cascade. |

## Matching rules (pipeline, `firewatch/alerts.py`)
- An event matches a place when:
  - its tier is in the place's tiers,
  - its location is inside the box or within the radius (haversine), and
  - `first_seen` is after the place was created and within the last 24 h.

  The last two rules stop a new place, or an outage, from producing a flood of email.
- Events flagged as persistent heat sources never alert.
- **Instant places:** one email per user per run, listing every new matching fire across
  their places. Each (place, fire) pair is logged so it is never sent again.
- **Daily places:** collected and sent once a day, on the first run after 14:00 UTC
  (morning across Canada).
- **Email content:**
  - one row per fire: tier, nearest community, score, first seen, and a link to the fire
    on the map (`?fire=<id>`)
  - a per-place unsubscribe link (`?unsubscribe=<token>`)
  - the standard `List-Unsubscribe` header
- **Safety switches:**
  - `ALERTS_ALLOWLIST` (comma-separated emails): when set, only these addresses receive
    mail. It stays set until the domain is verified.
  - `ALERTS_DRY_RUN=1` logs what would be sent and sends nothing.
  - Resend free-tier limit (100/day): the run sends at most 80 emails and logs the rest.

## Until the domain is verified
- Resend delivers only to the account owner's address, from `onboarding@resend.dev`.
- Supabase's built-in email is limited to a few per hour. Login codes go through Resend
  SMTP, configured in the Supabase dashboard (Auth → SMTP).
- So during testing, only the owner's address can sign in and receive alerts.
- Going public means: verify the domain in Resend, change `ALERTS_FROM` and the SMTP
  sender, and remove `ALERTS_ALLOWLIST`.

## Tests
- Pipeline:
  - matching, dedupe, digest timing, the allowlist, dry run, the daily cap and email
    rendering
  - Supabase and Resend HTTP mocked with `responses`
- Web:
  - sign-in flow, place create, list and delete, unsubscribe page, and hidden UI when
    unconfigured
  - supabase-js mocked
- The SQL migration is checked against a real database once the project exists
  (`supabase db push`, then policy checks with the anon key).
