-- M1: saved places and alert logs (docs/M1_DESIGN.md).
-- Each user sees and edits only their own rows (row-level security). The pipeline reads
-- targets through alert_targets(), which only the service role may call.

create table public.places (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  kind text not null check (kind in ('bbox', 'radius')),
  bbox double precision[] check (bbox is null or array_length(bbox, 1) = 4),
  lat double precision check (lat is null or lat between -90 and 90),
  lon double precision check (lon is null or lon between -180 and 180),
  radius_km double precision check (radius_km is null or radius_km between 5 and 300),
  tiers smallint[] not null default '{3,2}' check (tiers <@ '{1,2,3}' and cardinality(tiers) > 0),
  cadence text not null default 'instant' check (cadence in ('instant', 'daily')),
  unsub_token uuid not null default gen_random_uuid() unique,
  created_at timestamptz not null default now(),
  constraint place_shape check (
    (kind = 'bbox' and bbox is not null and bbox[1] < bbox[3] and bbox[2] < bbox[4])
    or (kind = 'radius' and lat is not null and lon is not null and radius_km is not null)
  )
);
create index places_user on public.places (user_id);

-- at most 10 places per user
create function public.places_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.places where user_id = new.user_id) >= 10 then
    raise exception 'You can save up to 10 places.';
  end if;
  return new;
end $$;
create trigger places_limit before insert on public.places
  for each row execute function public.places_limit();

alter table public.places enable row level security;
create policy "own places: read" on public.places for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own places: add" on public.places for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "own places: change" on public.places for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own places: remove" on public.places for delete to authenticated
  using (user_id = (select auth.uid()));
-- The browser may read every column except the unsubscribe token (that lives in emails
-- only). Column grants only bite once the default table-wide SELECT is revoked.
revoke all on public.places from anon;
revoke select on public.places from authenticated;
grant select (id, user_id, name, kind, bbox, lat, lon, radius_km, tiers, cadence, created_at)
  on public.places to authenticated;

-- every (place, fire) pair sent, so a fire is never emailed twice for a place
create table public.alert_sends (
  id bigint generated always as identity primary key,
  place_id uuid not null references public.places (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  event_id text not null,
  sent_at timestamptz not null default now(),
  unique (place_id, event_id)
);
alter table public.alert_sends enable row level security;
revoke all on public.alert_sends from anon;
create policy "own sends: read" on public.alert_sends for select to authenticated
  using (user_id = (select auth.uid()));
-- no insert/update/delete policies: only the service role (which bypasses RLS) writes

-- at most one daily digest per user per day
create table public.digest_days (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  primary key (user_id, day)
);
alter table public.digest_days enable row level security;
revoke all on public.digest_days from anon, authenticated;

-- pipeline: places with their owner's email; service role only
create function public.alert_targets()
returns table (
  id uuid, user_id uuid, email text, name text, kind text, bbox double precision[],
  lat double precision, lon double precision, radius_km double precision, tiers smallint[],
  cadence text, unsub_token uuid, created_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select p.id, p.user_id, u.email::text, p.name, p.kind, p.bbox, p.lat, p.lon, p.radius_km,
         p.tiers, p.cadence, p.unsub_token, p.created_at
  from public.places p join auth.users u on u.id = p.user_id
  where u.email is not null and u.email_confirmed_at is not null
$$;
revoke all on function public.alert_targets() from public, anon, authenticated;
grant execute on function public.alert_targets() to service_role;

-- one-click unsubscribe from an email link, no sign-in needed (the token is a random uuid)
create function public.unsubscribe(token uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare gone text;
begin
  delete from public.places where unsub_token = token returning name into gone;
  return gone;  -- the place name, or null if the link was already used
end $$;
revoke all on function public.unsubscribe(uuid) from public;
grant execute on function public.unsubscribe(uuid) to anon, authenticated;

-- "Delete my account": removes the user; places and logs cascade
create function public.delete_me() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in.';
  end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.delete_me() from public, anon;
grant execute on function public.delete_me() to authenticated;
