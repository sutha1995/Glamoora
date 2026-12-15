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
// the amount. Unpaid bookings only; re-payment is refused.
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
  const url = `${base}/rest/v1/bookings?id=eq.${encodeURIComponent(bookingId)}&select=id,ref,price,payment_status`;
  const res = await fetch(url, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  const rows = await res.json().catch(() => []);
  return Array.isArray(rows) ? rows[0] ?? null : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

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
  if (booking.payment_status !== 'unpaid') {
    return json({ error: 'This booking is already paid or refunded.', already: true }, 409);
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

  // Prefer the customer's chosen method; if it is not enabled on the HitPay
  // account yet, retry without a method filter — HitPay then shows its hosted
  // checkout page with every method the account has enabled.
  let res = await fetch(`${apiBase}/payment-requests`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...base, payment_methods: [METHOD_ENUM[body.method ?? ''] ?? 'card'] }),
  });
  let data = await res.json().catch(() => null);
  if (!res.ok && data?.message?.includes('unavailable')) {
    res = await fetch(`${apiBase}/payment-requests`, { method: 'POST', headers, body: JSON.stringify(base) });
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
