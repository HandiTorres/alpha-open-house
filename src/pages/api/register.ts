import type { APIRoute } from "astro";
import { sql, sessionById } from "../../lib/db";
import { emit, whenLine, sessionVars } from "../../lib/events";
import { env } from "../../lib/env";

const clean = (v: unknown, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const realPhone = (v: string) => {
  // First-layer check only (Alejandro, Dec 12): 10 US digits, not all the same, no 555-01xx. No SMS code.
  const d = v.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if (d.length !== 10 || /^(\d)\1{9}$/.test(d) || /^\d{3}55501\d{2}$/.test(d) || /^[01]/.test(d)) return null;
  return `+1${d}`;
};

export const POST: APIRoute = async ({ request }) => {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const email = clean(b.email, 200).toLowerCase();
  const sessionId = clean(b.session_id, 64);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Please enter a real email." }, 400);

  const session = await sessionById(sessionId);
  if (!session || session.status === "cancelled" || session.status === "ended")
    return json({ error: "That session isn't open. Pick another time." }, 400);

  const mobileRaw = clean(b.mobile, 32);
  const mobile = mobileRaw ? realPhone(mobileRaw) : null;
  if (mobileRaw && !mobile) return json({ error: "Please check the mobile number." }, 400);
  const consent = b.sms_consent === true && !!mobile;

  const [p] = (await sql()`
    insert into registrants (email, parent_first, parent_last, student_first, grade, sport, mobile,
                             sms_consent, sms_consent_at, sms_consent_text, family_id, source, utm)
    values (${email}, ${clean(b.parent_first)}, ${clean(b.parent_last)}, ${clean(b.student_first)},
            ${clean(b.grade, 20)}, ${clean(b.sport, 40) || null}, ${mobile}, ${consent}, ${consent ? new Date().toISOString() : null},
            ${consent ? clean(b.consent_text, 600) : null}, ${clean(b.family_id, 64) || null},
            ${clean(b.source, 80) || null}, ${JSON.stringify(b.utm ?? {})})
    on conflict (email) do update set
      parent_first  = coalesce(nullif(excluded.parent_first, ''), registrants.parent_first),
      parent_last   = coalesce(nullif(excluded.parent_last, ''), registrants.parent_last),
      student_first = coalesce(nullif(excluded.student_first, ''), registrants.student_first),
      grade         = coalesce(nullif(excluded.grade, ''), registrants.grade),
      sport         = coalesce(nullif(excluded.sport, ''), registrants.sport),
      mobile        = coalesce(excluded.mobile, registrants.mobile),
      sms_consent   = registrants.sms_consent or excluded.sms_consent,
      sms_consent_at = coalesce(registrants.sms_consent_at, excluded.sms_consent_at),
      sms_consent_text = coalesce(registrants.sms_consent_text, excluded.sms_consent_text),
      family_id     = coalesce(registrants.family_id, excluded.family_id)
    returning id, parent_first, parent_last, student_first, grade, sport`) as {
    id: string;
    parent_first: string;
    student_first: string;
    grade: string;
    parent_last: string | null;
    sport: string | null;
  }[];

  // Re-registering resets the state to registered (decided Dec 4).
  const [r] = (await sql()`
    insert into registrations (registrant_id, session_id) values (${p.id}, ${session.id})
    on conflict (registrant_id, session_id) do update set state = 'registered', classified_at = null
    returning id, join_token`) as { id: string; join_token: string }[];

  const base = env.siteUrl();
  const joinUrl =
    session.kind === "on_demand" ? `${base}/open-house/watch?t=${r.join_token}` : `${base}/open-house/live/${session.id}?t=${r.join_token}`;

  await emit({
    name: "open_house.registered",
    email,
    registrationId: r.id,
    sessionId: session.id,
    payload: {
      session_id: session.id,
      when_line: whenLine(session.starts_at),
      join_link: joinUrl,
      calendar_link: `${base}/api/ics?t=${r.join_token}`,
      first_name: p.parent_first || "",
      athlete_first_name: p.student_first || "your athlete",
      grade: p.grade || "athlete",
      // names the Resend automations read
      ...sessionVars(session.starts_at),
      join_url: joinUrl,
      calendar_url: `${base}/api/ics?t=${r.join_token}`,
    },
    contact: { firstName: p.parent_first, lastName: p.parent_last, properties: { grade: p.grade, sport: p.sport, athlete_first_name: p.student_first, source: "open_house" } },
  });

  return json({ ok: true, token: r.join_token, join_url: joinUrl, registered_url: `/open-house/registered?t=${r.join_token}` });
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
