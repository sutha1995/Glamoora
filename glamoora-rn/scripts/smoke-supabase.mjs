// Smoke test: the exact client path supabaseRepository exercises —
// signInWithPassword (anon key) -> RLS-filtered reads -> rule RPC write.
// Run: node scripts/smoke-supabase.mjs
import { createClient } from '@supabase/supabase-js';

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
if (!URL || !KEY) {
  console.error('set EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY');
  process.exit(1);
}
const c = createClient(URL, KEY);

// 1. demo sign-in
const { data: sess, error: sErr } = await c.auth.signInWithPassword({
  email: 'maya@glamoora.my',
  password: 'demo123',
});
if (sErr) throw sErr;
console.log('1. signed in:', sess.user.email, sess.user.id);

// 2. RLS-filtered reads (public catalogue + own private rows)
const [cats, profs, svcs, books, addrs] = await Promise.all([
  c.from('categories').select('id').then((r) => r.data?.length),
  c.from('profiles').select('id').then((r) => r.data?.length),
  c.from('services').select('id,provider_id,price,duration,location_type,active').then((r) => r.data),
  c.from('bookings').select('id,ref,payment_status').then((r) => r.data),
  c.from('customer_addresses').select('id,label').then((r) => r.data),
]);
console.log(`2. reads: categories=${cats} profiles=${profs} services=${svcs?.length} bookings=${books?.length} my-addresses=${addrs?.length}`);
const mine = books.filter((b) => b.payment_status === 'unpaid');
console.log('   my unpaid bookings:', mine.map((b) => b.ref).join(', ') || 'none');

// 3. rule write: create a booking via RPC (the seam createBooking uses)
const svc = svcs.find((s) => s.active && s.location_type === 'provider');
const day = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
const { data: booking, error: bErr } = await c.rpc('create_booking', {
  p_service_id: svc.id,
  p_date: day,
  p_start: '14:00',
  p_location: 'Provider studio',
  p_notes: 'backend-swap smoke test',
  p_visit_lat: null,
  p_visit_lng: null,
});
if (bErr) throw bErr;
console.log(`3. rpc create_booking -> ${booking.ref} (${booking.price} MYR, ${booking.status})`);

// 4. cancel it again through the state machine (releases the slot)
const { error: cErr } = await c.rpc('set_booking_status', { p_booking_id: booking.id, p_action: 'cancel' });
if (cErr) throw cErr;
const { data: after } = await c.from('bookings').select('status').eq('id', booking.id).single();
console.log('4. cancel ->', after.status);

await c.auth.signOut();
console.log('SMOKE OK');
