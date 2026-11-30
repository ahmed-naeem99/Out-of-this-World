import type { SupabaseClient } from '@supabase/supabase-js';

/** Read once at startup, before the app rewrites the URL from its own state. */
export const UNSUBSCRIBE_TOKEN: string | null =
  typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('unsubscribe');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type UnsubscribeResult = { ok: true; place: string } | { ok: false; reason: 'used' | 'invalid' | 'error' };

export async function unsubscribe(client: SupabaseClient, token: string): Promise<UnsubscribeResult> {
  if (!UUID.test(token)) return { ok: false, reason: 'invalid' };
  const { data, error } = await client.rpc('unsubscribe', { token });
  if (error) return { ok: false, reason: 'error' };
  return typeof data === 'string' && data ? { ok: true, place: data } : { ok: false, reason: 'used' };
}
