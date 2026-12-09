import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { describeAlerts, describePlace, MAX_PLACES, TIER_NAMES, useAccount, type Cadence, type NewPlace } from '../account/account';
import type { Bbox } from '../data/types';

/** Email sign-in (6-digit code), saved places and alert settings. Hidden when accounts are not configured. */
export function AlertsMenu({ client: given = null, load, aoi }: { client?: SupabaseClient | null; load?: () => Promise<SupabaseClient | null>; aoi: Bbox | null }) {
  const [client, setClient] = useState<SupabaseClient | null>(given);
  const enabled = given !== null || load !== undefined;
  const acct = useAccount(client);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // load the account library on first open (or right away if a session may exist to restore)
  useEffect(() => {
    if (client || !load || !open) return;
    let alive = true;
    void load().then((c) => alive && setClient(c));
    return () => {
      alive = false;
    };
  }, [client, load, open]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  if (!enabled) return null;

  return (
    <div className="alerts-menu" ref={ref}>
      {/* the label is hidden on small screens, so the button carries the name itself */}
      <button className="nav-btn" aria-haspopup="dialog" aria-expanded={open} aria-label="Email alerts" onClick={() => setOpen(!open)}>
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 6h18v12H3zM3 7l9 6 9-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        </svg>
        <span className="long">Email alerts</span>
      </button>
      {open && (
        <div className="popover alerts-pop" role="dialog" aria-label="Email alerts">
          {!client ? <p className="muted" role="status">Loading</p> : acct.session ? <SignedIn acct={acct} aoi={aoi} /> : <SignIn acct={acct} />}
          {acct.error && <p className="form-error" role="alert">{acct.error}</p>}
        </div>
      )}
    </div>
  );
}

type Acct = ReturnType<typeof useAccount>;

function SignIn({ acct }: { acct: Acct }) {
  const id = useId();
  const [value, setValue] = useState('');
  const [code, setCode] = useState('');
  if (acct.step === 'code')
    return (
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void acct.verify(code);
        }}
      >
        <p className="pop-title">Check your email</p>
        <p className="muted">We sent a 6-digit code to {acct.email}. It works for 15 minutes.</p>
        <label htmlFor={`${id}-code`}>Code</label>
        <input id={`${id}-code`} className="field code-field" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required
          value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        <button className="btn primary" disabled={acct.busy || code.length !== 6}>Sign in</button>
        <button type="button" className="btn quiet" onClick={() => { setCode(''); acct.restart(); }}>Use a different email</button>
      </form>
    );
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        void acct.sendCode(value);
      }}
    >
      <p className="pop-title">Get an email when a fire starts near you</p>
      <p className="muted">Sign in with your email. We'll send a 6-digit code: no password needed.</p>
      <label htmlFor={`${id}-email`}>Email</label>
      <input id={`${id}-email`} className="field" type="email" autoComplete="email" required value={value} onChange={(e) => setValue(e.target.value)} />
      <button className="btn primary" disabled={acct.busy}>Send code</button>
      <p className="fine">We store only your email and the places you save. Delete your account any time.</p>
    </form>
  );
}

function SignedIn({ acct, aoi }: { acct: Acct; aoi: Bbox | null }) {
  const [adding, setAdding] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const full = acct.places.length >= MAX_PLACES;
  return (
    <div className="stack">
      <p className="pop-title">Your places</p>
      {acct.places.length === 0 && !adding && <p className="muted">No places yet. Add one to get an email when a fire starts there.</p>}
      {acct.places.length > 0 && (
        <ul className="place-list">
          {acct.places.map((p) => (
            <li key={p.id}>
              <div>
                <strong>{p.name}</strong>
                <span>{describePlace(p)}</span>
                <span>{describeAlerts(p)}</span>
              </div>
              <button className="btn quiet" aria-label={`Remove ${p.name}`} disabled={acct.busy} onClick={() => void acct.removePlace(p.id)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <AddPlace aoi={aoi} busy={acct.busy} onCancel={() => setAdding(false)} onSave={async (p) => { if (await acct.addPlace(p)) setAdding(false); }} />
      ) : (
        <button className="btn primary" disabled={full} onClick={() => setAdding(true)}>
          {full ? `Up to ${MAX_PLACES} places` : 'Add a place'}
        </button>
      )}
      <div className="account-foot">
        <span className="muted">Signed in as {acct.session?.user.email}</span>
        <div className="row">
          <button className="btn quiet" onClick={() => void acct.signOut()}>Sign out</button>
          {confirmDelete ? (
            <span className="row" role="group" aria-label="Confirm account deletion">
              <span className="muted">Delete your account and all places?</span>
              <button className="btn danger" onClick={() => void acct.deleteAccount()}>Delete</button>
              <button className="btn quiet" onClick={() => setConfirmDelete(false)}>Keep</button>
            </span>
          ) : (
            <button className="btn quiet" onClick={() => setConfirmDelete(true)}>Delete account</button>
          )}
        </div>
      </div>
    </div>
  );
}

function AddPlace({ aoi, busy, onSave, onCancel }: { aoi: Bbox | null; busy: boolean; onSave: (p: NewPlace) => void; onCancel: () => void }) {
  const id = useId();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'bbox' | 'radius'>(aoi ? 'bbox' : 'radius');
  const [lat, setLat] = useState('');
  const [lon, setLon] = useState('');
  const [radius, setRadius] = useState('50');
  const [tiers, setTiers] = useState<number[]>([3, 2]);
  const [cadence, setCadence] = useState<Cadence>('instant');
  const [locError, setLocError] = useState<string | null>(null);

  const la = Number(lat), lo = Number(lon), r = Number(radius);
  const pointOk = lat !== '' && lon !== '' && Math.abs(la) <= 90 && Math.abs(lo) <= 180 && r >= 5 && r <= 300;
  const valid = name.trim().length > 0 && tiers.length > 0 && (kind === 'bbox' ? aoi !== null : pointOk);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    onSave({
      name: name.trim(), kind, tiers, cadence,
      bbox: kind === 'bbox' ? aoi : null,
      lat: kind === 'radius' ? la : null,
      lon: kind === 'radius' ? lo : null,
      radius_km: kind === 'radius' ? r : null,
    });
  };

  const locate = () => {
    setLocError(null);
    if (!navigator.geolocation) return setLocError('Your browser does not share location.');
    navigator.geolocation.getCurrentPosition(
      (pos) => { setLat(pos.coords.latitude.toFixed(3)); setLon(pos.coords.longitude.toFixed(3)); },
      () => setLocError('Location was not shared. Type the coordinates instead.'),
      { timeout: 10_000 },
    );
  };

  return (
    <form className="stack add-place" onSubmit={submit} aria-label="Add a place">
      <label htmlFor={`${id}-name`}>Name</label>
      <input id={`${id}-name`} className="field" maxLength={60} required placeholder="Cabin, Home, Mom's place" value={name} onChange={(e) => setName(e.target.value)} />

      <fieldset className="plain">
        <legend>Area</legend>
        <label className="choice">
          <input type="radio" name={`${id}-kind`} checked={kind === 'bbox'} disabled={!aoi} onChange={() => setKind('bbox')} />
          <span>The area selected on the map{aoi ? `: ${describePlace({ kind: 'bbox', bbox: aoi, lat: null, lon: null, radius_km: null })}` : ' (pick a province or draw a box first)'}</span>
        </label>
        <label className="choice">
          <input type="radio" name={`${id}-kind`} checked={kind === 'radius'} onChange={() => setKind('radius')} />
          <span>Around a point</span>
        </label>
      </fieldset>

      {kind === 'radius' && (
        <div className="point-grid">
          <label>Latitude<input className="field" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} placeholder="55.28" /></label>
          <label>Longitude<input className="field" inputMode="decimal" value={lon} onChange={(e) => setLon(e.target.value)} placeholder="-114.77" /></label>
          <label>Radius (km)<input className="field" type="number" min={5} max={300} value={radius} onChange={(e) => setRadius(e.target.value)} /></label>
          <button type="button" className="btn quiet" onClick={locate}>Use my location</button>
          {locError && <p className="form-error" role="alert">{locError}</p>}
        </div>
      )}

      <fieldset className="plain">
        <legend>Email me about</legend>
        {[3, 2, 1].map((t) => (
          <label key={t} className="choice">
            <input type="checkbox" checked={tiers.includes(t)} onChange={() => setTiers((ts) => (ts.includes(t) ? ts.filter((x) => x !== t) : [...ts, t]))} />
            <span>{TIER_NAMES[t]} fires</span>
          </label>
        ))}
      </fieldset>

      <label htmlFor={`${id}-cadence`}>How often</label>
      <select id={`${id}-cadence`} className="field" value={cadence} onChange={(e) => setCadence(e.target.value as Cadence)}>
        <option value="instant">Right away (checked every 15 minutes)</option>
        <option value="daily">Once a day, in the morning</option>
      </select>

      <div className="row">
        <button className="btn primary" disabled={busy || !valid}>Save place</button>
        <button type="button" className="btn quiet" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
