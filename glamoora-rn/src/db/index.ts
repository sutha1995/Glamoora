/**
 * Backend selection — the one place a data store is chosen.
 *
 * `EXPO_PUBLIC_BACKEND=supabase` (plus EXPO_PUBLIC_SUPABASE_URL /
 * EXPO_PUBLIC_SUPABASE_ANON_KEY) runs the hosted Postgres backend via
 * `supabaseRepository`: a hydrated synchronous cache kept fresh with
 * Supabase Realtime, rule-bearing writes through the SECURITY DEFINER RPCs.
 * Anything else runs the seeded offline `localRepository`.
 */
import { localRepository } from './local';
import { supabaseRepository } from './supabase';
import type { Repository } from './repository';

export type BackendKind = 'local' | 'supabase';

const BACKEND = (process.env.EXPO_PUBLIC_BACKEND || 'local') as BackendKind;

function select(): Repository {
  if (BACKEND === 'supabase') {
    if (!process.env.EXPO_PUBLIC_SUPABASE_URL || !process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY) {
      // Intentional, visible fallback rather than a silent blank app.
      console.warn(
        '[glamoora] EXPO_PUBLIC_BACKEND=supabase but EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY are missing — using the local store.'
      );
      return localRepository;
    }
    return supabaseRepository;
  }
  return localRepository;
}

export const backend: BackendKind = BACKEND;
export const repo: Repository = select();
export type { Repository };
export { localRepository, supabaseRepository };
