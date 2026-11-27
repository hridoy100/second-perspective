import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** False when env vars are missing → the app runs in mock mode (UI preview, nothing saved). */
export const isConfigured = Boolean(url && key && !url.includes("YOUR-PROJECT-REF"));

export const supabase: SupabaseClient | null = isConfigured
  ? createClient(url!, key!, { auth: { persistSession: false } })
  : null;
