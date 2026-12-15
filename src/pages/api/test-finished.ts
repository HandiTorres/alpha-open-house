import type { APIRoute } from "astro";
import { sql } from "../../lib/db";
import { env } from "../../lib/env";

/**
 * Called by whoever builds the placement test when an athlete finishes it:
 *   POST { email } with header x-admin-key: ADMIN_KEY
 * Records test_finished_at, so reports and follow-ups know who already took the test.
 * (Jelani's session is no longer a reward for finishing it: Alejandro, Dec 14 2026.)
 */
export const POST: APIRoute = async ({ request }) => {
  if (request.headers.get("x-admin-key") !== env.adminKey()) return new Response(null, { status: 401 });
  const { email } = (await request.json().catch(() => ({}))) as { email?: string };
  if (!email) return new Response(null, { status: 400 });
  const [p] = (await sql()`
    update registrants set test_finished_at = coalesce(test_finished_at, now())
    where email = ${email.toLowerCase()} returning id`) as { id: string }[];
  return new Response(JSON.stringify({ ok: true, registrant: !!p }), { headers: { "content-type": "application/json" } });
};
