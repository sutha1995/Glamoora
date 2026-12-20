// ============================================================================
// hitpay-webhook — HitPay confirms a completed payment; we settle the booking.
//
// Register this URL in HitPay Dashboard > Developers > Webhook Endpoints and
// subscribe to the `payment_request.completed` event. Set with:
//   supabase secrets set HITPAY_SALT=<salt from Dashboard > Developers > API Keys>
//   supabase config: functions.hitpay-webhook.verify_jwt = false
//
// Every request is authenticated by the `Hitpay-Signature` header —
// HMAC-SHA256 of the raw body using the dashboard salt. Orders are marked
// paid ONLY here, never on the client redirect.
// ============================================================================

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/** HitPay enum -> the label recorded on the booking. Mirrors
 *  glamoora-rn/src/payments/methods.ts HITPAY_METHOD_LABEL. */
const METHOD_LABEL: Record<string, string> = {
  card: 'Card',
  fpx: 'FPX',
  duitnow: 'DuitNow QR',
  touch_n_go: 'TNG eWallet',
  shopee_pay: 'ShopeePay',
  grabpay_direct: 'GrabPay',
};

async function hmacVariants(raw: string, salt: string): Promise<string[]> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(salt), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(raw)));
  const hex = [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
  const b64 = btoa(String.fromCharCode(...sig));
  // HitPay's docs don't pin an encoding for Hitpay-Signature — accept both.
  return [hex.toLowerCase(), hex.toUpperCase(), b64];
}

function restHeaders(key: string): HeadersInit {
  return { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
}

/** Constant-time string comparison for webhook signatures. */
function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const len = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < len; i += 1) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

interface PaymentPayload {
  id?: string;
  status?: string;
  reference_number?: string;
  amount?: string | number;
  currency?: string;
  payment_methods?: unknown[];
  payments?: { id?: string }[];
}

async function settleBooking(supabaseUrl: string, serviceKey: string, args: {
  p_booking_id: string;
  p_status: string;
  p_method: string;
  p_real: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`${supabaseUrl}/rest/v1/rpc/set_payment_status`, {
    method: 'POST',
    headers: restHeaders(serviceKey),
    body: JSON.stringify(args),
  });
  if (res.ok) return { ok: true };
  const err = await res.text().catch(() => '');
  return { ok: false, error: err.slice(0, 300) };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return new Response('POST only', { status: 405, headers: CORS });

  const salt = Deno.env.get('HITPAY_SALT');
  if (!salt) return new Response('HitPay salt not configured', { status: 500, headers: CORS });

  const raw = await req.text();
  const signature = (req.headers.get('Hitpay-Signature') ?? '').trim();
  const expected = await hmacVariants(raw, salt);
  let signatureOk = false;
  for (const candidate of expected) {
    signatureOk = constantTimeEqual(candidate, signature) || signatureOk;
  }
  if (!signature || !signatureOk) {
    return new Response('Invalid signature', { status: 401, headers: CORS });
  }

  let payload: PaymentPayload & { event_type?: string; payment_request?: PaymentPayload };
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response('Bad payload', { status: 400, headers: CORS });
  }

  if (payload.event_type && payload.event_type !== 'payment_request.completed') {
    return new Response('ignored', { status: 200, headers: CORS });
  }

  const pr = payload.payment_request ?? payload;
  if (pr.status !== 'completed') {
    // Not a settled payment (e.g. pending) — acknowledge and ignore.
    return new Response('ignored', { status: 200, headers: CORS });
  }
  if (!pr.reference_number) {
    return new Response('Missing reference_number', { status: 400, headers: CORS });
  }
  const paidAmount = Number(pr.amount);
  if (!Number.isFinite(paidAmount)) {
    return new Response('Missing or invalid amount', { status: 400, headers: CORS });
  }
  const currency = String(pr.currency ?? '').trim().toUpperCase();
  if (currency !== 'MYR') {
    return new Response('Currency mismatch', { status: 400, headers: CORS });
  }

  // payment_methods may arrive as strings or as objects (shape has changed
  // between API versions) — normalise before the label lookup.
  const first = pr.payment_methods?.[0];
  const methodKey = typeof first === 'string'
    ? first
    : (first && typeof first === 'object')
      ? (first as { code?: string; name?: string; method?: string }).code
        ?? (first as { name?: string; method?: string }).method
        ?? (first as { name?: string }).name
      : undefined;

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

  // reference_number is the booking ref (GLM-…).
  const findRes = await fetch(
    `${supabaseUrl}/rest/v1/bookings?ref=eq.${encodeURIComponent(pr.reference_number)}&select=id,payment_status,status,price`,
    { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } },
  );
  const rows = await findRes.json().catch(() => []);
  const booking = Array.isArray(rows) ? rows[0] : null;
  if (!booking) return new Response('Unknown reference', { status: 404, headers: CORS });
  if (booking.status === 'cancelled' || booking.status === 'rejected' || booking.status === 'no_show') {
    return new Response('Booking is not payable', { status: 409, headers: CORS });
  }
  if (Math.abs(paidAmount - Number(booking.price)) > 0.005) {
    return new Response('Amount mismatch', { status: 400, headers: CORS });
  }
  if (booking.payment_status !== 'unpaid') {
    // Idempotent: a retried webhook for an already-settled booking is fine.
    return new Response('already settled', { status: 200, headers: CORS });
  }

  const methodLabel = METHOD_LABEL[methodKey ?? ''] ?? 'Card';
  const r = await settleBooking(supabaseUrl, serviceKey, {
    p_booking_id: booking.id,
    p_status: 'mock_paid',
    p_method: methodLabel,
    p_real: true, // real gateway settlement — the label must not say "(mock)"
  });
  if (!r.ok) return new Response(`Settlement failed: ${r.error}`, { status: 500, headers: CORS });

  // Remember the HitPay payment id so refunds can target the charge.
  const paymentId = pr.payments?.[0]?.id ?? pr.id;
  if (paymentId) {
    try {
      await fetch(`${supabaseUrl}/rest/v1/bookings?id=eq.${booking.id}`, {
        method: 'PATCH',
        headers: restHeaders(serviceKey),
        body: JSON.stringify({ payment_ref: paymentId }),
      });
    } catch {
      // Best effort: the booking is already settled; a later retry is idempotent.
    }
  }

  return new Response('ok', { status: 200, headers: CORS });
});
