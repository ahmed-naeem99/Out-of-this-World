import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// The project URL and anon key are public by design (row-level security protects the data).
// Without them the account features are hidden and the rest of the site works as before.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabase: SupabaseClient | null =
  url && anon ? createClient(url, anon, { auth: { persistSession: true, detectSessionInUrl: false } }) : null;
