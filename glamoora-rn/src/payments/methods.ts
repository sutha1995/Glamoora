/**
 * Payment methods — the single source of truth for what Glamoora accepts,
 * shared by the checkout UI, the HitPay seam and the tests.
 *
 * No React imports: this file must stay runnable on plain Node (verified in
 * `src/__tests__/payments.test.ts`).
 */

export interface PayMethod {
  /** Stable key stored on the booking label (e.g. "Paid via TNG eWallet"). */
  key: string;
  label: string;
  /** Ionicons glyph name. */
  icon: string;
  sub: string;
}

/** Checkout methods Glamoora accepts (mock today; HitPay when configured). */
export const PAY_METHODS: PayMethod[] = [
  { key: 'Card', label: 'Credit / debit card', icon: 'card-outline', sub: 'Visa · Mastercard' },
  { key: 'Apple Pay', label: 'Apple Pay', icon: 'logo-apple', sub: 'One-tap wallet' },
  { key: 'Google Pay', label: 'Google Pay', icon: 'logo-google', sub: 'One-tap wallet' },
  { key: 'FPX', label: 'Online banking (FPX)', icon: 'globe-outline', sub: 'Maybank, CIMB, RHB…' },
  { key: 'DuitNow QR', label: 'DuitNow QR', icon: 'qr-code-outline', sub: 'Scan with any bank or wallet app' },
  { key: 'TNG eWallet', label: "Touch 'n Go eWallet", icon: 'phone-portrait-outline', sub: 'TNG eWallet balance' },
  { key: 'ShopeePay', label: 'ShopeePay', icon: 'storefront-outline', sub: 'ShopeePay wallet & SPayLater' },
  { key: 'GrabPay', label: 'GrabPay', icon: 'car-sport-outline', sub: 'GrabPay wallet & PayLater' },
];

/**
 * Method key -> HitPay `payment_methods[]` enum for Malaysia.
 * Apple Pay and Google Pay ride HitPay's `card` rail. Enum reference:
 * https://docs.hitpayapp.com/apis/guide/payment-methods-reference (MY tab).
 */
export const HITPAY_METHOD_ENUM: Record<string, string> = {
  Card: 'card',
  'Apple Pay': 'card',
  'Google Pay': 'card',
  FPX: 'fpx',
  'DuitNow QR': 'duitnow',
  'TNG eWallet': 'touch_n_go',
  ShopeePay: 'shopee_pay',
  GrabPay: 'grabpay_direct',
};

/** HitPay enum -> the label Glamoora records on the booking. */
export const HITPAY_METHOD_LABEL: Record<string, string> = {
  card: 'Card',
  fpx: 'FPX',
  duitnow: 'DuitNow QR',
  touch_n_go: 'TNG eWallet',
  shopee_pay: 'ShopeePay',
  grabpay_direct: 'GrabPay',
};

/**
 * Methods currently approved on the HitPay account. In HitPay mode only these
 * appear at checkout — offering a method HitPay cannot charge yet would send
 * customers to a dead end. Overridable without a rebuild via
 * `EXPO_PUBLIC_HITPAY_METHODS` (comma-separated method keys).
 */
const DEFAULT_LIVE_METHODS = ['Card', 'FPX', 'DuitNow QR', 'TNG eWallet'];

const envLive = (process.env.EXPO_PUBLIC_HITPAY_METHODS || '')
  .split(',')
  .map((s: string) => s.trim())
  .filter(Boolean);

export const LIVE_HITPAY_METHODS: string[] = envLive.length ? envLive : DEFAULT_LIVE_METHODS;

export function isLiveMethod(key: string): boolean {
  return LIVE_HITPAY_METHODS.includes(key);
}

/**
 * The method list the checkout sheet should show. Without HitPay configured
 * the demo shows the full catalogue (honest mock settles anything); with
 * HitPay configured only gateway-approved methods are offered.
 */
export function methodsForCheckout(hitpayLive: boolean): PayMethod[] {
  return hitpayLive ? PAY_METHODS.filter((m) => isLiveMethod(m.key)) : PAY_METHODS;
}
