/**
 * Transactional email rendering (offline mirror of the send-emails Edge Function).
 *
 * Pure domain code: local/demo mode records rendered-ready payloads in the
 * outbox, and the hosted Resend Edge Function renders the same templates from
 * the same payload shapes. Keep both in sync when editing.
 */
import type {
  Booking,
  EmailPayload,
  EmailTemplate,
  PayoutStatementEmailPayload,
  ReminderEmailPayload,
  WelcomeEmailPayload,
} from '../types';
import { visitStartMs } from './tracking';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MYT_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

export interface RenderedEmail {
  html: string;
  text: string;
}

export interface BookingReminderSlot {
  template: 'reminder_24h' | 'reminder_1h';
  scheduledAt: number;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      default: return '&#39;';
    }
  });
}

function textValue(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value.replace(/\s+/g, ' ').trim() || fallback;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return fallback;
}

function numValue(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function money(value: unknown): string {
  const n = numValue(value);
  return `RM ${(Math.round(n * 100) / 100).toFixed(2)}`;
}

export function formatFriendlyDate(date: unknown): string {
  const raw = textValue(date);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) return raw;
  const month = Number(match[2]);
  if (month < 1 || month > 12) return raw;
  return `${Number(match[3])} ${MONTHS[month - 1]} ${match[1]}`;
}

export function formatMYDateTime(value: unknown): string {
  const raw = textValue(value);
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return raw;
  const d = new Date(ms + MYT_OFFSET_MS);
  const hour24 = d.getUTCHours();
  const hour12 = hour24 % 12 || 12;
  const minute = String(d.getUTCMinutes()).padStart(2, '0');
  const suffix = hour24 < 12 ? 'am' : 'pm';
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${hour12}:${minute} ${suffix} MYT`;
}

export function subjectForEmail(template: EmailTemplate, payload: EmailPayload): string {
  if (template === 'welcome_customer') {
    const p = payload as WelcomeEmailPayload;
    return `Welcome to Glamoora, ${textValue(p.name, 'there')}`;
  }
  if (template === 'welcome_provider') {
    const p = payload as WelcomeEmailPayload;
    return `Welcome to Glamoora Studio, ${textValue(p.studioName, textValue(p.name, 'your studio'))}`;
  }
  if (template === 'reminder_24h') {
    const p = payload as ReminderEmailPayload;
    return `Appointment reminder: ${textValue(p.serviceName, 'your appointment')} on ${formatFriendlyDate(p.date)} at ${textValue(p.start)}`;
  }
  if (template === 'reminder_1h') {
    const p = payload as ReminderEmailPayload;
    return `Starting soon: ${textValue(p.serviceName, 'your appointment')} at ${textValue(p.start)}`;
  }
  const p = payload as PayoutStatementEmailPayload;
  return `Your Glamoora payout statement · ${money(p.totalNet)}`;
}

function layout(input: {
  eyebrow: string;
  heading: string;
  intro?: string;
  body: string;
  preheader: string;
  footerNote?: string;
}): string {
  const intro = input.intro
    ? `<p style="margin:12px 0 0 0;font-size:15px;line-height:1.65;color:#5A524A;">${escapeHtml(input.intro)}</p>`
    : '';
  const footer = input.footerNote || 'This is a transactional email about your Glamoora account or booking.';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(input.heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F7F3EC;color:#1C1815;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(input.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F7F3EC;">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:#FFFFFF;border:1px solid #ECE5DA;border-radius:24px;overflow:hidden;">
<tr><td style="padding:28px 32px 0 32px;">
<div style="font-family:Georgia,'Times New Roman',serif;font-size:22px;letter-spacing:2px;color:#7A1F42;font-weight:600;">GLAMOORA</div>
<div style="font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:#9C7B34;margin-top:4px;">${escapeHtml(input.eyebrow)}</div>
</td></tr>
<tr><td style="padding:22px 32px 0 32px;">
<h1 style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:29px;line-height:1.25;font-weight:600;color:#1C1815;letter-spacing:-0.2px;">${escapeHtml(input.heading)}</h1>
${intro}
</td></tr>
<tr><td style="padding:20px 32px 30px 32px;font-size:15px;line-height:1.65;color:#5A524A;">
${input.body}
</td></tr>
<tr><td style="padding:20px 32px 28px 32px;background-color:#F6EDEF;border-top:1px solid #ECE5DA;font-size:12px;line-height:1.6;color:#5A524A;">
<div style="font-weight:600;color:#7A1F42;">Glamour, delivered to your door.</div>
<div style="margin-top:6px;">${escapeHtml(footer)}</div>
</td></tr>
</table>
<div style="max-width:600px;margin:16px auto 0;font-size:11px;line-height:1.5;color:#6F665C;text-align:center;">Glamoora · Beauty services, at home</div>
</td></tr>
</table>
</body>
</html>`;
}

function welcomeCustomerHtml(payload: WelcomeEmailPayload): RenderedEmail {
  const name = textValue(payload.name, 'there');
  const rows: [string, string][] = [
    ['Vetted professionals', 'Every studio is reviewed before it appears on Glamoora.'],
    ['Studio or at home', 'Book at the studio or choose an at-home visit where available.'],
    ['Clear prices', 'See the service price and any travel fee before you confirm.'],
  ];
  const rowHtml = rows.map(([title, copy]) => `<tr>
<td valign="top" style="padding:12px 12px 12px 0;width:34%;font-weight:600;color:#1C1815;">${escapeHtml(title)}</td>
<td valign="top" style="padding:12px 0;color:#5A524A;">${escapeHtml(copy)}</td>
</tr>`).join('');
  const body = `<p style="margin:0 0 12px 0;">Hi ${escapeHtml(name)},</p>
<p style="margin:0 0 18px 0;color:#5A524A;">Your Glamoora account is ready. Discover trusted beauty professionals and book your next appointment in a few taps.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #ECE5DA;border-bottom:1px solid #ECE5DA;margin-bottom:18px;">${rowHtml}</table>
<p style="margin:0;color:#5A524A;">Open Glamoora whenever you are ready — we are glad you are here.</p>`;
  const text = `Hi ${name},

Welcome to Glamoora. Your account is ready.

What you can do:
- Discover vetted beauty professionals.
- Book at the studio or choose an at-home visit where available.
- See clear prices, including any travel fee, before you confirm.

Open Glamoora whenever you are ready — we are glad you are here.

Glamour, delivered to your door.`;
  return {
    html: layout({
      eyebrow: 'Welcome',
      heading: 'Welcome to Glamoora',
      intro: 'A little more glamour, wherever you are.',
      body,
      preheader: 'Your Glamoora account is ready — book trusted beauty professionals.',
    }),
    text,
  };
}

function welcomeProviderHtml(payload: WelcomeEmailPayload): RenderedEmail {
  const name = textValue(payload.name, 'there');
  const studio = textValue(payload.studioName, `${name === 'there' ? 'Your' : name + "'s"} Studio`);
  const rows: [string, string][] = [
    ['Complete your profile', 'Add your bio, portfolio and service locations so customers know what to expect.'],
    ['Publish your services', 'Set prices, durations and availability for studio or at-home appointments.'],
    ['Request verification', 'Verification is granted only after review; your badge appears once approved.'],
  ];
  const rowHtml = rows.map(([title, copy]) => `<tr>
<td valign="top" style="padding:12px 12px 12px 0;width:36%;font-weight:600;color:#1C1815;">${escapeHtml(title)}</td>
<td valign="top" style="padding:12px 0;color:#5A524A;">${escapeHtml(copy)}</td>
</tr>`).join('');
  const body = `<p style="margin:0 0 12px 0;">Hi ${escapeHtml(name)},</p>
<p style="margin:0 0 18px 0;color:#5A524A;">Your professional account for <strong style="color:#1C1815;">${escapeHtml(studio)}</strong> is ready. Set up your studio so customers can find and book you.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #ECE5DA;border-bottom:1px solid #ECE5DA;margin-bottom:18px;">${rowHtml}</table>
<p style="margin:0;color:#5A524A;">Open Glamoora Studio to finish your profile and start accepting bookings.</p>`;
  const text = `Hi ${name},

Your Glamoora Studio account for ${studio} is ready.

Next steps:
- Complete your profile: bio, portfolio and service locations.
- Publish your services, prices, durations and availability.
- Request verification when your profile is complete. Verification is granted only after review.

Open Glamoora Studio to finish your profile and start accepting bookings.

Glamour, delivered to your door.`;
  return {
    html: layout({
      eyebrow: 'Glamoora Studio',
      heading: `Welcome to Glamoora Studio, ${studio}`,
      intro: 'Your professional account is ready for the finishing touches.',
      body,
      preheader: `${studio} is ready on Glamoora Studio.`,
    }),
    text,
  };
}

function reminderHtml(template: 'reminder_24h' | 'reminder_1h', payload: ReminderEmailPayload): RenderedEmail {
  const customer = textValue(payload.customerName, 'there');
  const service = textValue(payload.serviceName, 'your appointment');
  const provider = textValue(payload.providerName, 'Your professional');
  const start = textValue(payload.start);
  const end = textValue(payload.end);
  const time = end ? `${start} – ${end}` : start;
  const location = textValue(payload.location, 'See your booking in Glamoora');
  const place = payload.locType === 'customer' ? `At-home visit · ${location}` : location;
  const isSoon = template === 'reminder_1h';
  const when = isSoon ? 'in about 1 hour' : 'in about 24 hours';
  const heading = isSoon ? 'Your appointment starts in 1 hour' : 'Your appointment is in 24 hours';
  const rows: [string, string][] = [
    ['Service', service],
    ['Specialist', provider],
    ['Date', formatFriendlyDate(payload.date)],
    ['Time', time],
    [payload.locType === 'customer' ? 'Visit' : 'Location', place],
    ['Booking reference', textValue(payload.ref)],
  ];
  const rowHtml = rows.map(([label, value]) => `<tr>
<td valign="top" style="padding:10px 12px 10px 0;width:36%;font-size:12px;letter-spacing:0.5px;text-transform:uppercase;color:#6F665C;">${escapeHtml(label)}</td>
<td valign="top" style="padding:10px 0;font-weight:600;color:#1C1815;">${escapeHtml(value)}</td>
</tr>`).join('');
  const body = `<p style="margin:0 0 12px 0;">Hi ${escapeHtml(customer)},</p>
<p style="margin:0 0 16px 0;color:#5A524A;">This is a friendly reminder that your <strong style="color:#1C1815;">${escapeHtml(service)}</strong> with ${escapeHtml(provider)} starts ${escapeHtml(when)}.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F6EDEF;border-left:4px solid #7A1F42;border-radius:14px;">
<tr><td style="padding:10px 18px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rowHtml}</table>
</td></tr>
</table>
<p style="margin:18px 0 0 0;color:#5A524A;">Need to make a change? Open Glamoora to manage this booking. Your specialist's arrival window, where applicable, is shown in the app.</p>`;
  const text = `Hi ${customer},

Your ${service} with ${provider} starts ${when}.

Date: ${formatFriendlyDate(payload.date)}
Time: ${time}
${payload.locType === 'customer' ? 'Visit' : 'Location'}: ${place}
Booking reference: ${textValue(payload.ref)}

Need to make a change? Open Glamoora to manage this booking.

Glamour, delivered to your door.`;
  return {
    html: layout({
      eyebrow: isSoon ? 'Starting soon' : 'Appointment reminder',
      heading,
      intro: `${service} with ${provider}.`,
      body,
      preheader: `${service} with ${provider} starts ${when}.`,
      footerNote: 'This reminder was sent because your booking is confirmed.',
    }),
    text,
  };
}

function payoutStatementHtml(payload: PayoutStatementEmailPayload): RenderedEmail {
  const provider = textValue(payload.providerName, 'there');
  const batchLabel = textValue(payload.batchLabel, 'your weekly payout');
  const paidAt = formatMYDateTime(payload.paidAt);
  const lines = Array.isArray(payload.lines) ? payload.lines : [];
  const lineHtml = lines.map((line) => `<tr>
<td style="padding:14px 0;border-bottom:1px solid #ECE5DA;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td valign="top" style="padding-right:12px;">
<div style="font-weight:600;color:#1C1815;">${escapeHtml(textValue(line.serviceName, 'Appointment'))}</div>
<div style="margin-top:4px;font-size:12px;line-height:1.5;color:#6F665C;">${escapeHtml(formatFriendlyDate(line.date))} · ${escapeHtml(textValue(line.start))} · ${escapeHtml(textValue(line.ref))}</div>
</td>
<td valign="top" align="right" style="white-space:nowrap;font-size:13px;line-height:1.6;color:#5A524A;">
<div>Gross ${escapeHtml(money(line.gross))}</div>
<div>Fee −${escapeHtml(money(line.fee))}</div>
<div style="font-weight:600;color:#1C1815;">Net ${escapeHtml(money(line.net))}</div>
</td>
</tr></table>
</td>
</tr>`).join('');
  const body = `<p style="margin:0 0 12px 0;">Hi ${escapeHtml(provider)},</p>
<p style="margin:0 0 18px 0;color:#5A524A;">Your payout for <strong style="color:#1C1815;">${escapeHtml(batchLabel)}</strong> has been sent. Here is your income statement for this batch.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F6EDEF;border-radius:18px;margin-bottom:20px;">
<tr><td style="padding:20px 20px 18px 20px;">
<div style="font-size:12px;letter-spacing:0.5px;text-transform:uppercase;color:#6F665C;">Total transferred</div>
<div style="font-family:Georgia,'Times New Roman',serif;font-size:32px;line-height:1.2;font-weight:600;color:#7A1F42;margin-top:4px;">${escapeHtml(money(payload.totalNet))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:14px;font-size:13px;color:#5A524A;">
<tr><td style="padding:3px 0;">Gross earnings</td><td align="right" style="padding:3px 0;font-weight:600;color:#1C1815;">${escapeHtml(money(payload.totalGross))}</td></tr>
<tr><td style="padding:3px 0;">Platform fee (10%)</td><td align="right" style="padding:3px 0;font-weight:600;color:#1C1815;">−${escapeHtml(money(payload.totalFee))}</td></tr>
</table>
</td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:13px;color:#5A524A;margin-bottom:20px;">
<tr><td style="padding:3px 0;">Batch</td><td align="right" style="padding:3px 0;color:#1C1815;">${escapeHtml(batchLabel)}</td></tr>
<tr><td style="padding:3px 0;">Paid</td><td align="right" style="padding:3px 0;color:#1C1815;">${escapeHtml(paidAt)}</td></tr>
<tr><td style="padding:3px 0;">Booking lines</td><td align="right" style="padding:3px 0;color:#1C1815;">${lines.length}</td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #ECE5DA;">${lineHtml}</table>
<p style="margin:18px 0 0 0;font-size:12px;line-height:1.6;color:#6F665C;">The platform fee is 10% of gross earnings. This statement includes only the payout lines confirmed and paid in this batch.</p>`;
  const textLines = lines.map((line) => `- ${formatFriendlyDate(line.date)} · ${textValue(line.serviceName, 'Appointment')} (${textValue(line.ref)})\n  Gross ${money(line.gross)} | Fee ${money(line.fee)} | Net ${money(line.net)}`).join('\n');
  const text = `Hi ${provider},

Your payout for ${batchLabel} has been sent.

Paid: ${paidAt}
Total transferred: ${money(payload.totalNet)}
Gross earnings: ${money(payload.totalGross)}
Platform fee (10%): ${money(payload.totalFee)}

Booking lines (${lines.length}):
${textLines || '- No booking lines'}

The platform fee is 10% of gross earnings. This statement includes only the payout lines confirmed and paid in this batch.

Glamour, delivered to your door.`;
  return {
    html: layout({
      eyebrow: 'Payout statement',
      heading: 'Your payout statement',
      intro: `${batchLabel} has been paid.`,
      body,
      preheader: `${money(payload.totalNet)} was sent for ${batchLabel}.`,
      footerNote: 'This income statement was generated when your payout batch was confirmed as paid.',
    }),
    text,
  };
}

export function renderEmail(template: EmailTemplate, payload: EmailPayload): RenderedEmail {
  if (template === 'welcome_customer') return welcomeCustomerHtml(payload as WelcomeEmailPayload);
  if (template === 'welcome_provider') return welcomeProviderHtml(payload as WelcomeEmailPayload);
  if (template === 'reminder_24h' || template === 'reminder_1h') {
    return reminderHtml(template, payload as ReminderEmailPayload);
  }
  return payoutStatementHtml(payload as PayoutStatementEmailPayload);
}

/** Confirmed bookings get a 24-hour and a 1-hour reminder, only when still in the future. */
export function bookingReminders(
  booking: Pick<Booking, 'date' | 'start' | 'status'>,
  now: number = Date.now()
): BookingReminderSlot[] {
  if (booking.status !== 'confirmed' || !booking.start) return [];
  const startMs = visitStartMs(booking.date, booking.start);
  if (!Number.isFinite(startMs)) return [];
  const slots: BookingReminderSlot[] = [
    { template: 'reminder_24h', scheduledAt: startMs - DAY_MS },
    { template: 'reminder_1h', scheduledAt: startMs - HOUR_MS },
  ];
  return slots.filter((slot) => slot.scheduledAt > now);
}
