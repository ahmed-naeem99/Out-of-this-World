import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useState } from 'react';
import type { Bbox } from '../data/types';

export type Cadence = 'instant' | 'daily';
export interface SavedPlace {
  id: string;
  name: string;
  kind: 'bbox' | 'radius';
  bbox: Bbox | null;
  lat: number | null;
  lon: number | null;
  radius_km: number | null;
  tiers: number[];
  cadence: Cadence;
  created_at: string;
}
export type NewPlace = Omit<SavedPlace, 'id' | 'created_at'>;

export const MAX_PLACES = 10;
const COLUMNS = 'id,name,kind,bbox,lat,lon,radius_km,tiers,cadence,created_at';

const deg = (v: number, pos: string, neg: string) => `${Math.abs(v).toFixed(1)}°${v >= 0 ? pos : neg}`;

/** "Within 50 km of 55.00°N, 115.00°W" or "49.0°N–60.0°N, 120.0°W–110.0°W" */
export function describePlace(p: Pick<SavedPlace, 'kind' | 'bbox' | 'lat' | 'lon' | 'radius_km'>): string {
  if (p.kind === 'radius' && p.lat != null && p.lon != null && p.radius_km != null)
    return `Within ${Math.round(p.radius_km)} km of ${deg(p.lat, 'N', 'S')}, ${deg(p.lon, 'E', 'W')}`;
  if (p.kind === 'bbox' && p.bbox) {
    const [w, s, e, n] = p.bbox;
    return `${deg(s, 'N', 'S')}–${deg(n, 'N', 'S')}, ${deg(w, 'E', 'W')}–${deg(e, 'E', 'W')}`;
  }
  return 'Unknown area';
}

export const TIER_NAMES: Record<number, string> = { 3: 'Confirmed', 2: 'Active', 1: 'Potential' };
export const describeAlerts = (p: Pick<SavedPlace, 'tiers' | 'cadence'>) =>
  `${[...p.tiers].sort((a, b) => b - a).map((t) => TIER_NAMES[t]).join(', ')}; ${p.cadence === 'daily' ? 'daily email' : 'email right away'}`;

/** Plain-language messages for what Supabase reports. */
export function friendly(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('expired') || m.includes('invalid') || m.includes('otp')) return 'That code is wrong or has expired. Request a new one.';
  if (m.includes('rate') || m.includes('too many') || m.includes('security purposes')) return 'Too many codes requested. Wait a minute, then try again.';
  if (m.includes('up to 10')) return `You can save up to ${MAX_PLACES} places.`;
  if (m.includes('fetch') || m.includes('network')) return 'Could not reach the account service. Check your connection.';
  return 'Something went wrong. Try again.';
}

type Step = 'email' | 'code';

export function useAccount(client: SupabaseClient | null) {
  const [session, setSession] = useState<Session | null>(null);
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [places, setPlaces] = useState<SavedPlace[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!client) return;
    void client.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = client.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, [client]);

  const loadPlaces = useCallback(async () => {
    if (!client) return;
    const { data, error: e } = await client.from('places').select(COLUMNS).order('created_at');
    if (e) setError(friendly(e.message));
    else setPlaces((data ?? []) as SavedPlace[]);
  }, [client]);

  useEffect(() => {
    if (session) void loadPlaces();
    else setPlaces([]);
  }, [session, loadPlaces]);

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true);
    setError(null);
    try {
      const { error: e } = await fn();
      if (e) setError(friendly(e.message));
      return !e;
    } catch (e) {
      setError(friendly(String(e)));
      return false;
    } finally {
      setBusy(false);
    }
  };

  return {
    enabled: client !== null,
    session,
    step,
    email,
    places,
    busy,
    error,
    sendCode: async (to: string) => {
      if (!client) return;
      const ok = await run(() => client.auth.signInWithOtp({ email: to.trim(), options: { shouldCreateUser: true } }));
      if (ok) {
        setEmail(to.trim());
        setStep('code');
      }
    },
    verify: async (code: string) => {
      if (!client) return;
      const ok = await run(() => client.auth.verifyOtp({ email, token: code.trim(), type: 'email' }));
      if (ok) setStep('email');
    },
    restart: () => {
      setStep('email');
      setError(null);
    },
    signOut: async () => {
      if (client) await run(() => client.auth.signOut());
    },
    addPlace: async (p: NewPlace) => {
      if (!client) return false;
      const ok = await run(() => client.from('places').insert(p).select(COLUMNS).single());
      if (ok) await loadPlaces();
      return ok;
    },
    removePlace: async (id: string) => {
      if (!client) return;
      const ok = await run(() => client.from('places').delete().eq('id', id));
      if (ok) setPlaces((ps) => ps.filter((x) => x.id !== id));
    },
    deleteAccount: async () => {
      if (!client) return;
      const ok = await run(() => client.rpc('delete_me'));
      if (ok) await client.auth.signOut();
    },
  };
}
