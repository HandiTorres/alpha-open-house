import type { APIRoute } from "astro";
import { sql } from "../../lib/db";
import { emit } from "../../lib/events";
import { jelaniUnlocked, watchedOpenHouse, type AttendanceState } from "../../lib/attendance";
import { env } from "../../lib/env";

/**
 * Called by whoever builds the placement test when an athlete finishes it:
 *   POST { email } with header x-admin-key: ADMIN_KEY
 * Sets test_finished_at and unlocks Jelani's session if the parent already watched the open house.
 * (If they watch later, the classify cron unlocks it then: whichever happens second sends it.)
 */
export const POST: APIRoute = async ({ request }) => {
  if (request.headers.get("x-admin-key") !== env.adminKey()) return new Response(null, { status: 401 });
  const { email } = (await request.json().catch(() => ({}))) as { email?: string };
  if (!email) return new Response(null, { status: 400 });
  const [p] = (await sql()`
    update registrants set test_finished_at = coalesce(test_finished_at, now())
    where email = ${email.toLowerCase()} returning id, jelani_unlocked_at`) as { id: string; jelani_unlocked_at: string | null }[];
  if (!p) return new Response(JSON.stringify({ ok: true, registrant: false }), { headers: { "content-type": "application/json" } });

  const regs = (await sql()`
    select id, session_id, state, replay_max_pct from registrations where registrant_id = ${p.id}`) as {
    id: string;
    session_id: string;
    state: AttendanceState;
    replay_max_pct: number;
  }[];
  const watched = regs.find((r) => watchedOpenHouse(r.state, r.session_id === "on-demand" ? r.replay_max_pct : 0));
  if (!p.jelani_unlocked_at && watched && jelaniUnlocked(true, true)) {
    await sql()`update registrants set jelani_unlocked_at = now() where id = ${p.id}`;
    await emit({ name: "jelani.unlocked", email: email.toLowerCase(), registrationId: watched.id, sessionId: watched.session_id, payload: { session_id: watched.session_id } });
  }
  return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json" } });
};
