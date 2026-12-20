/**
 * HitPay checkout seam (https://docs.hitpayapp.com).
 *
 * SECURITY: the HitPay API key and webhook salt must never ship in the app.
 * The app only ever talks to *your own* backend endpoint (a Supabase Edge
 * Function in this repo: `backend/supabase/functions/hitpay-checkout`), which
 * holds the secret, prices the booking server-side and creates the HitPay
 * payment request. When `EXPO_PUBLIC_HITPAY_CHECKOUT_URL` is unset, the app
 * falls back to the honest mock checkout — which is what the demo runs on.
 */
import { Linking } from 'react-native';
import { getAuthToken, setPaymentStatus } from '../db/core';
import type { Booking } from '../types';
import { HITPAY_METHOD_ENUM } from './methods';

/** Full URL of the deployed `hitpay-checkout` Edge Function. */
const CHECKOUT_URL = process.env.EXPO_PUBLIC_HITPAY_CHECKOUT_URL;

export interface CheckoutResult {
  ok: boolean;
  /**
   * true = the gateway settles asynchronously; the booking is marked paid by
   * the `hitpay-webhook` function after the customer completes checkout.
   * false = settled in-app right now (mock mode).
   */
  pending: boolean;
  error?: string;
}

export function hitpayConfigured(): boolean {
  return !!CHECKOUT_URL;
}

const BLOCKED_SCHEMES = ['javascript', 'data', 'file', 'blob', 'intent', 'content', 'vbscript', 'about'];

/**
 * Only open checkout URLs HitPay returned: https for web checkout/direct
 * links, and non-web custom schemes only for the payment app deep link.
 */
function safeCheckoutUrl(raw: unknown, allowAppScheme: boolean): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value || value.length > 2048 || /[\u0000-\u001f\s]/.test(value)) return null;
  const match = /^([a-z][a-z0-9+.-]*):/i.exec(value);
  if (!match) return null;
  const scheme = match[1].toLowerCase();
  if (scheme === 'https') return value;
  if (allowAppScheme && scheme !== 'http' && !BLOCKED_SCHEMES.includes(scheme)) return value;
  return null;
}

/**
 * Start collecting payment for a booking with the chosen method.
 * - Mock mode: settles through the local `unpaid -> mock_paid` machine.
 * - HitPay mode: asks the backend for a payment request, then opens the
 *   hosted checkout page, the provider deep link (GrabPay/ShopeePay) or the
 *   QR link. The webhook confirms payment later — the UI must not assume
 *   success here.
 */
export async function startCheckout(booking: Booking, method: string): Promise<CheckoutResult> {
  if (!CHECKOUT_URL) {
    // Demo mode — no gateway configured, settle instantly and honestly.
    if (!setPaymentStatus(booking.id, 'mock_paid', method)) {
      return { ok: false, pending: false, error: 'This payment cannot be settled in its current state.' };
    }
    return { ok: true, pending: false };
  }

  try {
    const token = await getAuthToken();
    if (!token) {
      return { ok: false, pending: false, error: 'Sign in again to pay for this booking.' };
    }
    const res = await fetch(CHECKOUT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ bookingId: booking.id, method }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || data.error) {
      return { ok: false, pending: false, error: data?.error || 'HitPay checkout failed. Try again.' };
    }
    const candidates: [unknown, boolean][] = [
      [data.directLinkAppUrl, true],
      [data.directLinkUrl, false],
      [data.checkoutUrl, false],
    ];
    let open: string | null = null;
    for (const [raw, allowApp] of candidates) {
      open = safeCheckoutUrl(raw, allowApp);
      if (open) break;
    }
    if (!open) {
      return { ok: false, pending: false, error: 'The payment service returned an invalid checkout link. Try again.' };
    }
    void Linking.openURL(open).catch(() => {});
    return { ok: true, pending: true };
  } catch {
    return { ok: false, pending: false, error: 'Could not reach the payment service. Check your connection.' };
  }
}
