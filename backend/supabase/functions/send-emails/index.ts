// ============================================================================
// send-emails — delivers queued Glamoora transactional emails through Resend.
//
// Called once a minute by pg_cron -> pg_net -> dispatch_email_outbox() with:
//   Authorization: Bearer ${SUPABASE_SERVICE_ROLE_KEY}
// config.jsonc sets verify_jwt = false (pg_net does not send a Supabase user
// JWT), so this function checks that service-role bearer itself.
//
// Secrets (never in the app):
//   RESEND_API_KEY   Resend API key (Dashboard > API Keys)
//   EMAIL_FROM       verified sender, e.g. "Glamoora <hello@your-domain>"
//
// Claims due rows atomically, renders HTML + text, sends sequentially, and
// records sent/failed/retry state in the same outbox. Retries use a stable
// Resend Idempotency-Key so a crash after acceptance does not double-send.
// ============================================================================

import { renderEmail, type EmailTemplate } from '../_shared/emails.ts';

const RESEND_URL = 'https://api.resend.com/emails';
const BATCH_SIZE = 10;
const REQUEST_TIMEOUT_MS = 15_000;
const PERMANENT_STATUSES = new Set([400, 401, 403, 404, 413, 422]);

interface OutboxRow {
  id: string;
  recipient_email: string;
  template: EmailTemplate;
  subject: string;
  payload: unknown;
  attempts: number;
}

interface ResendError {
  message?: string;
  name?: string;
  statusCode?: number;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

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

function errorText(value: unknown, fallback: string): string {
  if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 500);
  return fallback;
}

async function rpc(
  name: string,
  serviceKey: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const base = Deno.env.get('SUPABASE_URL')!.replace(/\/+$/, '');
  return await fetch(`${base}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
}

async function failRow(
  serviceKey: string,
  id: string,
  message: string,
  opts: { permanent?: boolean; retryAfterSeconds?: number } = {},
): Promise<void> {
  try {
    const res = await rpc('fail_email_outbox', serviceKey, {
      p_id: id,
      p_error: message,
      p_retry_after_seconds: opts.retryAfterSeconds ?? null,
      p_permanent: opts.permanent ?? false,
    });
    if (!res.ok) console.error(`fail_email_outbox ${id} -> HTTP ${res.status}`);
  } catch (e) {
    // The row stays 'sending' and is recovered by the next claim after 10 min.
    console.error(`fail_email_outbox ${id} failed:`, e instanceof Error ? e.message : String(e));
  }
}

async function completeRow(serviceKey: string, id: string, providerMessageId: string | null): Promise<void> {
  try {
    const res = await rpc('complete_email_outbox', serviceKey, {
      p_id: id,
      p_provider_message_id: providerMessageId,
    });
    if (!res.ok) console.error(`complete_email_outbox ${id} -> HTTP ${res.status}`);
  } catch (e) {
    console.error(`complete_email_outbox ${id} failed:`, e instanceof Error ? e.message : String(e));
  }
}

function retryAfterSeconds(res: Response): number | undefined {
  const raw = res.headers.get('retry-after')?.trim();
  if (!raw) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds);
  const at = Date.parse(raw);
  if (Number.isFinite(at)) {
    const delta = Math.ceil((at - Date.now()) / 1000);
    return delta > 0 ? delta : undefined;
  }
  return undefined;
}

async function sendOne(
  row: OutboxRow,
  apiKey: string,
  from: string,
): Promise<{ ok: true; id: string | null } | {
  ok: false;
  error: string;
  permanent: boolean;
  retryAfterSeconds?: number;
}> {
  let rendered: { html: string; text: string };
  try {
    rendered = renderEmail(row.template, row.payload);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Template render failed', permanent: true };
  }

  let res: Response;
  try {
    res = await fetch(RESEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `email-outbox-${row.id}`,
      },
      body: JSON.stringify({
        from,
        to: [row.recipient_email],
        subject: row.subject,
        html: rendered.html,
        text: rendered.text,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (e) {
    return {
      ok: false,
      error: `Resend request failed: ${e instanceof Error ? e.message : String(e)}`,
      permanent: false,
    };
  }

  const data = (await res.json().catch(() => null)) as ({ id?: string } & ResendError) | null;

  if (res.ok) {
    return { ok: true, id: typeof data?.id === 'string' ? data.id : null };
  }

  const message = data?.message || data?.name || `Resend rejected the email (HTTP ${res.status})`;
  return {
    ok: false,
    error: message,
    permanent: PERMANENT_STATUSES.has(res.status) || (res.status >= 400 && res.status < 500 && res.status !== 429 && res.status !== 409 && res.status !== 408 && res.status !== 425),
    retryAfterSeconds: retryAfterSeconds(res),
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'POST, OPTIONS' } });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceKey) return json({ error: 'SUPABASE_SERVICE_ROLE_KEY is not configured.' }, 500);

  const auth = req.headers.get('Authorization') ?? '';
  if (!constantTimeEqual(auth, `Bearer ${serviceKey}`)) {
    return json({ error: 'Unauthorized.' }, 401);
  }

  // Validate delivery configuration before claiming rows so a missing secret
  // never leaves messages stuck in 'sending'.
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('EMAIL_FROM')?.trim();
  if (!apiKey || !from) {
    return json({ error: 'Email delivery is not configured (RESEND_API_KEY or EMAIL_FROM missing).' }, 500);
  }

  let claimed: OutboxRow[] = [];
  try {
    const res = await rpc('claim_email_outbox', serviceKey, { p_limit: BATCH_SIZE });
    if (!res.ok) {
      const details = await res.text().catch(() => '');
      console.error(`claim_email_outbox -> HTTP ${res.status}: ${details.slice(0, 300)}`);
      return json({ error: 'Could not claim queued emails.' }, 500);
    }
    const rows = await res.json().catch(() => null);
    claimed = Array.isArray(rows) ? rows as OutboxRow[] : [];
  } catch (e) {
    console.error('claim_email_outbox failed:', e instanceof Error ? e.message : String(e));
    return json({ error: 'Could not claim queued emails.' }, 500);
  }

  let sent = 0;
  let failed = 0;
  for (const row of claimed) {
    const result = await sendOne(row, apiKey, from);
    if (result.ok) {
      await completeRow(serviceKey, row.id, result.id);
      sent += 1;
    } else {
      await failRow(serviceKey, row.id, result.error, {
        permanent: result.permanent,
        retryAfterSeconds: result.retryAfterSeconds,
      });
      failed += 1;
      console.error(`Email ${row.id} (${row.template}, attempt ${row.attempts}) failed:`, result.error.slice(0, 200));
    }
  }

  return json({ processed: claimed.length, sent, failed });
});
