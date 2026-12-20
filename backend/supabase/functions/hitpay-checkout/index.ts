// ============================================================================
// hitpay-checkout — creates a HitPay payment request for a Glamoora booking.
//
// The app calls this function with { bookingId, method }; it never touches
// HitPay or its API key directly. Secrets (set with `supabase secrets set`):
//   HITPAY_API_KEY        from HitPay Dashboard > Settings > API Keys
//   HITPAY_ENV            'production' or anything else (sandbox default)
//   HITPAY_REDIRECT_URL   where HitPay sends the customer back (your app URL)
//
// Price is read from the bookings table server-side — the client cannot set
// the amount. Only the signed-in customer who owns the booking may pay for it.
// Unpaid bookings only; re-payment is refused.
// ============================================================================

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/** Method key -> HitPay payment_methods[] enum (Malaysia). Mirrors
 *  glamoora-rn/src/payments/methods.ts — keep both in sync. */
const METHOD_ENUM: Record<string, string> = {
  Card: 'card',
  'Apple Pay': 'card',
  'Google Pay': 'card',
  FPX: 'fpx',
  'DuitNow QR': 'duitnow',
  'TNG eWallet': 'touch_n_go',
  ShopeePay: 'shopee_pay',
  GrabPay: 'grabpay_direct',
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
  const url = `${base}/rest/v1/bookings?id=eq.${encodeURIComponent(bookingId)}&select=id,ref,price,payment_status,status,customer_id`;
  const res = await fetch(url, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  const rows = await res.json().catch(() => []);
  return Array.isArray(rows) ? rows[0] ?? null : null;
}

/** Resolve the signed-in Supabase user from the request's Bearer access token. */
async function requireUser(req: Request): Promise<{ id: string } | null> {
  const base = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const auth = req.headers.get('Authorization') ?? '';
  if (!base || !anonKey || !auth.startsWith('Bearer ')) return null;
  const res = await fetch(`${base}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: auth },
  });
  if (!res.ok) return null;
  const user = (await res.json().catch(() => null)) as { id?: string } | null;
  return user?.id ? { id: user.id } : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const user = await requireUser(req);
  if (!user) return json({ error: 'Sign in to pay for your booking.' }, 401);

  const apiKey = Deno.env.get('HITPAY_API_KEY');
  if (!apiKey) return json({ error: 'Payments are not configured (HITPAY_API_KEY missing).' }, 500);

  let body: { bookingId?: string; method?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Send JSON { bookingId, method }.' }, 400);
  }
  if (!body.bookingId) return json({ error: 'Missing bookingId.' }, 400);

  const booking = await bookingRow(body.bookingId);
  if (!booking) return json({ error: 'Booking not found.' }, 404);
  if (booking.customer_id !== user.id) {
    return json({ error: 'You can only pay for your own bookings.' }, 403);
  }
  if (booking.status === 'cancelled' || booking.status === 'rejected' || booking.status === 'no_show') {
    return json({ error: 'This booking can no longer be paid.' }, 409);
  }
  if (booking.payment_status !== 'unpaid') {
    return json({ error: 'This booking is already paid or refunded.', already: true }, 409);
  }
  if (!(Number(booking.price) > 0)) {
    return json({ error: 'This booking has no payable amount.' }, 409);
  }

  const apiBase = Deno.env.get('HITPAY_ENV') === 'production'
    ? 'https://api.hit-pay.com/v1'
    : 'https://api.sandbox.hit-pay.com/v1';

  const base: Record<string, unknown> = {
    amount: Number(booking.price).toFixed(2),
    currency: 'MYR',
    reference_number: booking.ref, // webhook matches the booking by this ref
    purpose: `Glamoora booking ${booking.ref}`,
    allow_repeated_payments: false,
  };
  const redirectUrl = Deno.env.get('HITPAY_REDIRECT_URL');
  if (redirectUrl) base.redirect_url = redirectUrl;

  const headers = { 'X-BUSINESS-API-KEY': apiKey, 'Content-Type': 'application/json' };

  // Resolve the requested method: app keys ("DuitNow QR") map through the
  // enum table; raw HitPay enums ("duitnow") pass through; anything unknown
  // sends no filter at all, so HitPay shows every method the account has
  // enabled instead of silently offering an unapproved one.
  const requested = body.method ?? '';
  const resolved = METHOD_ENUM[requested]
    ?? (Object.values(METHOD_ENUM).includes(requested) ? requested : null);
  if (resolved) base.payment_methods = [resolved];

  let res = await fetch(`${apiBase}/payment-requests`, {
    method: 'POST',
    headers,
    body: JSON.stringify(base),
  });
  let data = await res.json().catch(() => null);
  if (!res.ok && data?.message?.includes('unavailable') && resolved) {
    const { payment_methods: _drop, ...withoutMethod } = base;
    res = await fetch(`${apiBase}/payment-requests`, { method: 'POST', headers, body: JSON.stringify(withoutMethod) });
    data = await res.json().catch(() => null);
  }

  if (!res.ok || !data?.id) {
    return json({ error: data?.message || 'HitPay rejected the payment request.' }, 502);
  }

  return json({
    paymentRequestId: data.id,
    // Hosted checkout page (all methods).
    checkoutUrl: data.url,
    // App-based methods return a provider redirect instead of a QR code.
    directLinkUrl: data.direct_link?.direct_link_url ?? null,
    directLinkAppUrl: data.direct_link?.direct_link_app_url ?? null,
    // QR-capable methods return QR data when generate_qr is used.
    qrCode: data.qr_code_data?.qr_code ?? null,
  });
});
