import type { SupabaseClient } from '@supabase/supabase-js';

// The project URL and anon key are public by design (row-level security protects the data).
// Without them the account features are hidden and the rest of the site works as before.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseEnabled = Boolean(url && anon);

let client: Promise<SupabaseClient | null> | null = null;

/** The account library (~50 KB gzipped) loads only when someone opens Email alerts or
 *  follows an unsubscribe link, not with the map. */
export function getSupabase(): Promise<SupabaseClient | null> {
  if (!supabaseEnabled) return Promise.resolve(null);
  client ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(url!, anon!, { auth: { persistSession: true, detectSessionInUrl: false } }),
  );
  return client;
}
