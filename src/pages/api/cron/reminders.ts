import type { APIRoute } from "astro";
import { sql } from "../../../lib/db";
import { emit, whenLine, sessionVars } from "../../../lib/events";
import { env } from "../../../lib/env";

/**
 * Runs every 5 minutes. Fires the two reminder events the Resend automations already listen for:
 *   open_house.day_before   about 24 hours before the start
 *   open_house.hour_before  about 60 minutes before the start (E3b; sends only if still registered)
 * The outbox's unique (name, registration_id) means each family gets each reminder once.
 * Texts (30 minutes before) are not here: the texting number and its registration aren't settled.
 */
export const GET: APIRoute = async ({ request }) => {
  const secret = env.cronSecret();
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) return new Response(null, { status: 401 });

  const windows = [
    { name: "open_house.day_before" as const, from: "23 hours 30 minutes", to: "24 hours 30 minutes" },
    { name: "open_house.hour_before" as const, from: "50 minutes", to: "70 minutes" },
  ];
  let sent = 0;
  for (const w of windows) {
    const rows = (await sql()`
      select r.id, r.join_token, p.email, p.student_first, p.grade, s.id as session_id, s.starts_at
      from registrations r join registrants p on p.id = r.registrant_id join sessions s on s.id = r.session_id
      where s.kind = 'live' and s.status = 'scheduled' and r.state = 'registered'
        and s.starts_at between now() + ${w.from}::interval and now() + ${w.to}::interval`) as {
      id: string;
      join_token: string;
      email: string;
      student_first: string | null;
      grade: string | null;
      session_id: string;
      starts_at: string;
    }[];
    for (const r of rows) {
      const ok = await emit({
        name: w.name,
        email: r.email,
        registrationId: r.id,
        sessionId: r.session_id,
        payload: {
          session_id: r.session_id,
          when_line: whenLine(r.starts_at),
          join_link: `${env.siteUrl()}/open-house/live/${r.session_id}?t=${r.join_token}`,
          join_url: `${env.siteUrl()}/open-house/live/${r.session_id}?t=${r.join_token}`,
          ...sessionVars(r.starts_at),
          athlete_first_name: r.student_first || "your athlete",
          grade: r.grade || "athlete",
        },
      });
      if (ok) sent++;
    }
  }
  return new Response(JSON.stringify({ ok: true, sent }), { headers: { "content-type": "application/json" } });
};
