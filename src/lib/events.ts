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

async function toResend(e: OutEvent): Promise<string> {
  const key = env.resendKey();
  if (!key) return "skipped: no RESEND_API_KEY";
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
export function whenLine(startsAt: string | Date, timeZone = "America/Chicago"): string {
  const d = new Date(startsAt);
  const day = d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone });
  const time = d
    .toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone })
    .toLowerCase()
    .replace(":00", "");
  const zone = timeZone === "America/Chicago" ? "Central" : timeZone;
  return `${day} at ${time} ${zone}`;
}
