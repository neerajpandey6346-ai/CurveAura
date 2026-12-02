"use client";

import { createBrowserClient } from "@supabase/ssr";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, supabaseConfigured } from "./env";

/** Browser client. Used only for auth (sign in, sign up, sign out). */
export function createClient() {
  if (!supabaseConfigured) {
    throw new Error("Supabase is not configured. Add the keys to .env.local (see README).");
  }
  return createBrowserClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
}
