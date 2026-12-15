/**
 * Tracking: everything about a family lands in Neon (one home). PostHog only gets a copy.
 *  - ensureSchema(): creates the tracking tables the first time any tracking code runs (no terminal needed).
 *  - matching: every row is tied to an open house registrant by email or phone when we can.
 *  - keys: 'read' keys for /api/v1 and /mcp, 'ingest' keys for the intake endpoints. Only a hash is stored.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { sql } from "./db";
import { migrate } from "./setup";

/** Bump when db/schema.sql changes; the next request applies it once (every statement is IF NOT EXISTS). */
export const SCHEMA_VERSION = "2026-12-15-tracking-1";
let schemaOk = false;
export async function ensureSchema() {
  if (schemaOk) return;
  try {
    const rows = (await sql()`select value from app_meta where key = 'schema'`) as { value: string }[];
    if (rows[0]?.value === SCHEMA_VERSION) {
      schemaOk = true;
      return;
    }
  } catch {
    /* app_meta doesn't exist yet: migrate below */
  }
  await migrate();
  await sql()`insert into app_meta (key, value) values ('schema', ${SCHEMA_VERSION})
              on conflict (key) do update set value = excluded.value, updated_at = now()`;
  schemaOk = true;
}

/** +1XXXXXXXXXX for US numbers, + and digits for others, null when it isn't a phone number. */
export function normPhone(v: unknown): string | null {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const s = String(v).trim();
  const d = s.replace(/\D/g, "");
  if (d.length === 10) return `+1${d}`;
  if (d.length === 11 && d.startsWith("1")) return `+${d}`;
  if (s.startsWith("+") && d.length >= 8 && d.length <= 15) return `+${d}`;
  return null;
}

export const normEmail = (v: unknown) => {
  const e = typeof v === "string" ? v.trim().toLowerCase() : "";
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
};

export async function registrantFor(email: string | null, phone: string | null): Promise<string | null> {
  if (email) {
    const r = (await sql()`select id from registrants where email = ${email} limit 1`) as { id: string }[];
    if (r[0]) return r[0].id;
  }
  if (phone) {
    const r = (await sql()`select id from registrants where mobile = ${phone} order by created_at desc limit 1`) as { id: string }[];
    if (r[0]) return r[0].id;
  }
  return null;
}

// ---------- keys ----------
const hashKey = (k: string) => createHash("sha256").update(k).digest("hex");

export async function createKey(name: string, kind: "read" | "ingest") {
  const key = `${kind === "read" ? "alr" : "ali"}_${randomBytes(24).toString("base64url")}`;
  await sql()`insert into api_keys (name, kind, hash, last4) values (${name.slice(0, 80)}, ${kind}, ${hashKey(key)}, ${key.slice(-4)})`;
  return key; // shown once, in the admin's browser only
}

/** Bearer token, x-api-key header, or ?key= (for Claude connectors that only take a URL). */
export function keyFrom(request: Request): string | null {
  const auth = request.headers.get("authorization") ?? "";
  if (/^bearer\s+/i.test(auth)) return auth.replace(/^bearer\s+/i, "").trim();
  const x = request.headers.get("x-api-key");
  if (x) return x.trim();
  const q = new URL(request.url).searchParams.get("key");
  return q ? q.trim() : null;
}

export async function keyOk(request: Request, kind: "read" | "ingest"): Promise<{ id: string; name: string } | null> {
  const k = keyFrom(request);
  if (!k || k.length < 20) return null;
  await ensureSchema();
  const rows = (await sql()`select id, name, kind from api_keys where hash = ${hashKey(k)} and revoked_at is null`) as {
    id: string; name: string; kind: string;
  }[];
  const row = rows[0];
  // An ingest key can't read; a read key can't write.
  if (!row || row.kind !== kind) return null;
  await sql()`update api_keys set last_used_at = now() where id = ${row.id}`;
  return { id: row.id, name: row.name };
}

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// ---------- milestones ----------
export const MILESTONES = [
  "test_link_opened", "test_started", "test_finished", "shadow_booked", "shadow_attended", "shadow_missed",
  "call_booked", "call_done", "deposit_paid", "applied", "enrolled", "withdrawn",
] as const;
export type Milestone = (typeof MILESTONES)[number];

export const MILESTONE_LABEL: Record<string, string> = {
  test_link_opened: "Opened the test link", test_started: "Started the placement test", test_finished: "Finished the placement test",
  shadow_booked: "Booked a shadow day", shadow_attended: "Came to the shadow day", shadow_missed: "Missed the shadow day",
  call_booked: "Booked an admissions call", call_done: "Had the admissions call", deposit_paid: "Paid the deposit",
  applied: "Applied", enrolled: "Enrolled", withdrawn: "Withdrew",
};

export async function recordMilestone(m: {
  type: string; email?: unknown; phone?: unknown; at?: unknown; source?: string; ext_id?: unknown; props?: unknown;
}): Promise<{ ok: boolean; error?: string; duplicate?: boolean }> {
  const type = String(m.type ?? "").trim();
  if (!(MILESTONES as readonly string[]).includes(type)) return { ok: false, error: `type must be one of ${MILESTONES.join(", ")}` };
  const email = normEmail(m.email);
  const phone = normPhone(m.phone);
  if (!email && !phone) return { ok: false, error: "email or phone required" };
  const at = m.at ? new Date(String(m.at)) : new Date();
  if (isNaN(at.getTime())) return { ok: false, error: "at must be a date" };
  const ext = m.ext_id != null && String(m.ext_id).trim() ? String(m.ext_id).trim().slice(0, 120) : null;
  const source = (m.source ?? "api").slice(0, 30);
  const rid = await registrantFor(email, phone);
  const rows = (await sql()`
    insert into milestones (type, email, phone, registrant_id, source, ext_id, at, props)
    values (${type}, ${email}, ${phone}, ${rid}, ${source}, ${ext}, ${at.toISOString()}, ${JSON.stringify(m.props ?? {})}::text::jsonb)
    on conflict do nothing returning id`) as { id: number }[];
  if (type === "test_finished" && rid) await sql()`update registrants set test_finished_at = coalesce(test_finished_at, ${at.toISOString()}) where id = ${rid}`;
  return { ok: true, duplicate: rows.length === 0 };
}

// ---------- texts ----------
const STOP = /^\s*(stop|stopall|unsubscribe|cancel|end|quit|optout|opt out|revoke)\s*[.!]?\s*$/i;

export async function recordSms(t: {
  provider?: string; provider_id?: unknown; direction: "in" | "out"; phone: unknown; our_number?: unknown; body?: unknown;
  status?: unknown; sender?: unknown; template?: unknown; at?: unknown; raw?: unknown;
}): Promise<{ ok: boolean; error?: string; id?: number }> {
  const phone = normPhone(t.phone);
  if (!phone) return { ok: false, error: "phone required" };
  if (t.direction !== "in" && t.direction !== "out") return { ok: false, error: "direction must be in or out" };
  const at = t.at ? new Date(String(t.at)) : new Date();
  if (isNaN(at.getTime())) return { ok: false, error: "at must be a date" };
  const provider = String(t.provider ?? "unknown").slice(0, 30);
  const pid = t.provider_id != null && String(t.provider_id).trim() ? String(t.provider_id).slice(0, 120) : null;
  const body = String(t.body ?? "").slice(0, 4000);
  const rid = await registrantFor(null, phone);
  const status = t.status ? String(t.status).slice(0, 30) : t.direction === "in" ? "received" : null;
  const rows = (await sql()`
    insert into sms_messages (provider, provider_id, direction, phone, our_number, body, status, sender, template, registrant_id, at, raw)
    values (${provider}, ${pid}, ${t.direction}, ${phone}, ${t.our_number ? String(t.our_number).slice(0, 30) : null}, ${body}, ${status},
            ${t.sender ? String(t.sender).slice(0, 30) : t.direction === "in" ? "parent" : null}, ${t.template ? String(t.template).slice(0, 40) : null},
            ${rid}, ${at.toISOString()}, ${JSON.stringify(t.raw ?? {})}::text::jsonb)
    on conflict (provider, provider_id) do update set
      status = coalesce(excluded.status, sms_messages.status),
      body = case when excluded.body <> '' then excluded.body else sms_messages.body end
    returning id`) as { id: number }[];
  if (t.direction === "in" && STOP.test(body)) {
    await sql()`insert into sms_optouts (phone, source) values (${phone}, ${provider}) on conflict (phone) do nothing`;
    await sql()`update sms_messages set read = ${JSON.stringify({ intent: "stop", topic: "other", needs_person: false, summary: "Asked to stop texts." })}::text::jsonb,
                read_at = now() where id = ${rows[0]?.id}`;
  }
  return { ok: true, id: rows[0]?.id };
}

/** Status-only update (delivery receipts). */
export async function smsStatus(provider: string, providerId: string, status: string) {
  await sql()`update sms_messages set status = ${status.slice(0, 30)} where provider = ${provider} and provider_id = ${providerId}`;
}

// ---------- site ----------
export function deviceFrom(ua: string): string {
  if (/ipad|tablet|kindle|silk/i.test(ua)) return "tablet";
  if (/mobi|iphone|android/i.test(ua)) return "phone";
  return "desktop";
}
export const isBot = (ua: string) => !ua || /bot|crawl|spider|slurp|headless|lighthouse|preview|vercel|curl|wget|python|httpclient|facebookexternalhit/i.test(ua);
