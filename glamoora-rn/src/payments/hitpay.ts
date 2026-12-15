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
import { setPaymentStatus } from '../db/core';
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
    const res = await fetch(CHECKOUT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookingId: booking.id, method }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || data.error) {
      return { ok: false, pending: false, error: data?.error || 'HitPay checkout failed. Try again.' };
    }
    const open: string | undefined = data.directLinkAppUrl || data.directLinkUrl || data.checkoutUrl;
    if (open) void Linking.openURL(open);
    return { ok: true, pending: true };
  } catch {
    return { ok: false, pending: false, error: 'Could not reach the payment service. Check your connection.' };
  }
}
