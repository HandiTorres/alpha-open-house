/**
 * Tracking events out to Resend (email automations) and PostHog (funnel analytics).
 *
 * Every event goes through the events_out table first (the outbox), so:
 *  - one event per family per session (unique name + registration_id), never a duplicate email
 *  - a failed send is retried by the cron instead of being lost
 *  - we can audit what each family was sent
 *
 * Event names are the ones already created in the Alpha Sports Resend account (Dec 4 2026):
 * open_house.registered, open_house.day_before, open_house.hour_before, open_house.attended,
 * open_house.missed, open_house.replay_watched, jelani.unlocked (plus lead.created, test.*,
 * shadow_day.*, deposit.paid, which other parts of the funnel send).
 */
import { sql } from "./db";
import { env } from "./env";
import { whenLine, sessionVars } from "./when";
export { whenLine, sessionVars };

export type EventName =
  | "open_house.registered"
  | "open_house.day_before"
  | "open_house.hour_before"
  | "open_house.attended"
  | "open_house.missed"
  | "open_house.replay_watched"
  | "jelani.unlocked";

export interface OutEvent {
  name: EventName;
  email: string;
  registrationId?: string;
  sessionId?: string;
  payload: Record<string, string | number | boolean | null>;
  /** Fills the Resend contact first, so emails can use contact.first_name and contact.grade. */
  contact?: { firstName?: string | null; lastName?: string | null; properties?: Record<string, string | null | undefined> };
}

/**
 * The variable names the Resend automations read (checked against the live automations Dec 14 2026):
 * E1 sign-up: event.session_when, event.join_url, event.calendar_url, event.session_date
 * E3/E3b reminders: event.join_url, event.session_time
 * E4 came live, E7 missed: event.replay_url, event.shadow_url, event.test_url, event.call_url,
 *   event.next_session_url, event.next_session_when, event.attendance, event.session_date
 */

/** The three next-step links, only the ones that are set (unset ones fall back to the template's default). */
export function ctaVars(): Record<string, string> {
  const c = env.ctaUrls();
  const out: Record<string, string> = {};
  if (c.shadow) out.shadow_url = c.shadow;
  if (c.test) out.test_url = c.test;
  if (c.call) out.call_url = c.call;
  return out;
}

/** Queue then send. Returns false when this event was already sent for this registration. */
export async function emit(e: OutEvent): Promise<boolean> {
  const rows = (await sql()`
    insert into events_out (name, email, registration_id, session_id, payload)
    values (${e.name}, ${e.email}, ${e.registrationId ?? null}, ${e.sessionId ?? null}, ${JSON.stringify(e.payload)})
    on conflict (name, registration_id) do nothing
    returning id`) as { id: number }[];
  if (!rows.length) return false;
  await deliver(rows[0].id, e);
  return true;
}

/** Send one queued event. Also used by the cron to retry rows whose status isn't 'ok'. */
export async function deliver(id: number, e: OutEvent) {
  const [resend, posthog] = await Promise.all([toResend(e), toPostHog(e)]);
  await sql()`update events_out set resend_status = ${resend}, posthog_status = ${posthog} where id = ${id}`;
}

async function upsertContact(key: string, e: OutEvent) {
  if (!e.contact) return;
  const props = Object.fromEntries(Object.entries(e.contact.properties ?? {}).filter(([, v]) => v != null && v !== ""));
  const body = JSON.stringify({ email: e.email, first_name: e.contact.firstName || undefined, last_name: e.contact.lastName || undefined, properties: props });
  const headers = { authorization: `Bearer ${key}`, "content-type": "application/json" };
  try {
    const res = await fetch("https://api.resend.com/contacts", { method: "POST", headers, body });
    if (!res.ok) await fetch(`https://api.resend.com/contacts/${encodeURIComponent(e.email)}`, { method: "PATCH", headers, body });
  } catch { /* the event still goes out; the template falls back to "there" and "athlete" */ }
}

async function toResend(e: OutEvent): Promise<string> {
  const key = env.resendKey();
  if (!key) return "skipped: no RESEND_API_KEY";
  await upsertContact(key, e);
  try {
    const res = await fetch("https://api.resend.com/events/send", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ event: e.name, email: e.email, payload: e.payload }),
    });
    return res.ok ? "ok" : `error ${res.status}: ${(await res.text()).slice(0, 200)}`;
  } catch (err) {
    return `error: ${String(err).slice(0, 200)}`;
  }
}

async function toPostHog(e: OutEvent): Promise<string> {
  const key = env.posthogKey();
  if (!key) return "skipped: no POSTHOG_KEY";
  try {
    const res = await fetch(`${env.posthogHost()}/capture/`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        api_key: key,
        event: e.name,
        distinct_id: e.email.toLowerCase(), // same id the Learn More form should identify with
        properties: { ...e.payload, session_id: e.sessionId, source: "alpha-open-house" },
      }),
    });
    return res.ok ? "ok" : `error ${res.status}`;
  } catch (err) {
    return `error: ${String(err).slice(0, 200)}`;
  }
}

/** "Wednesday, Dec 16 at 6:30 pm Central": the when line every email and page uses. */
