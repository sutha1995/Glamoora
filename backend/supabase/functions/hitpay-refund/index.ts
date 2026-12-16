// ============================================================================
// hitpay-refund — refunds a paid booking through HitPay (admin only).
//
// The app asks the backend (never HitPay directly) to refund the real charge
// behind a booking. Reads the booking server-side; refuses unpaid or already
// refunded bookings. Requires a Supabase JWT of a Glamoora admin (verify_jwt
// stays on for this function).
//
// Secret (set with `supabase secrets set`):
//   HITPAY_API_KEY   from HitPay Dashboard > Settings > API Keys
//   HITPAY_ENV       'production' or anything else (sandbox default)
// ============================================================================

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

async function bookingRow(bookingId: string): Promise<Record<string, unknown> | null> {
  const base = Deno.env.get('SUPABASE_URL')!;
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const url = `${base}/rest/v1/bookings?id=eq.${encodeURIComponent(bookingId)}&select=id,ref,price,payment_status,payment_ref`;
  const res = await fetch(url, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  const rows = await res.json().catch(() => []);
  return Array.isArray(rows) ? rows[0] ?? null : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const apiKey = Deno.env.get('HITPAY_API_KEY');
  if (!apiKey) return json({ error: 'Payments are not configured (HITPAY_API_KEY missing).' }, 500);

  // Admin gate: the caller's JWT must carry a Glamoora admin profile.
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return json({ error: 'Sign in as a Glamoora admin.' }, 401);
  // Resolve the caller via their JWT: whoami through GoTrue, then the profile.
  const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: auth },
  });
  if (!userRes.ok) return json({ error: 'Sign in as a Glamoora admin.' }, 401);
  const user = (await userRes.json().catch(() => null)) as { id?: string } | null;
  if (!user?.id) return json({ error: 'Sign in as a Glamoora admin.' }, 401);
  const profRes = await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${user.id}&select=role`, {
    headers: { apikey: anonKey, Authorization: auth },
  });
  const profRows = (await profRes.json().catch(() => [])) as { role?: string }[];
  if (!Array.isArray(profRows) || profRows[0]?.role !== 'admin') {
    return json({ error: 'Only a Glamoora admin can issue refunds.' }, 403);
  }

  let body: { bookingId?: string; amount?: number };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Send JSON { bookingId }.' }, 400);
  }
  if (!body.bookingId) return json({ error: 'Missing bookingId.' }, 400);

  const booking = await bookingRow(body.bookingId);
  if (!booking) return json({ error: 'Booking not found.' }, 404);
  if (booking.payment_status !== 'mock_paid') {
    return json({ error: 'Only paid bookings can be refunded.', already: true }, 409);
  }
  if (!booking.payment_ref) {
    return json({ error: 'No HitPay charge is linked to this booking — refund it manually in the HitPay dashboard.' }, 409);
  }

  const apiBase = Deno.env.get('HITPAY_ENV') === 'production'
    ? 'https://api.hit-pay.com/v1'
    : 'https://api.sandbox.hit-pay.com/v1';

  const refundAmount = typeof body.amount === 'number' && body.amount > 0
    ? Math.min(body.amount, Number(booking.price)).toFixed(2)
    : Number(booking.price).toFixed(2);

  const res = await fetch(`${apiBase}/refunds`, {
    method: 'POST',
    headers: { 'X-BUSINESS-API-KEY': apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      payment_id: booking.payment_ref,
      amount: refundAmount,
      reason: `Glamoora booking ${booking.ref} refund`,
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || (data && (data as { message?: string }).message)) {
    const msg = (data as { message?: string })?.message || 'HitPay refused the refund.';
    return json({ error: msg, manual: true }, 502);
  }

  return json({
    refundId: (data as { id?: string })?.id ?? null,
    amount: refundAmount,
    bookingRef: booking.ref,
  });
});
