import type { APIRoute } from "astro";
import { env } from "../../lib/env";
import { ensureSchema, keyOk, recordMilestone } from "../../lib/track";

/**
 * Kept for whoever builds the placement test (the newer, general endpoint is /api/ingest/event):
 *   POST { email } with header x-admin-key: ADMIN_KEY, or Authorization: Bearer <ingest key>
 * Records a test_finished step (and test_finished_at on the family).
 */
export const POST: APIRoute = async ({ request }) => {
  let admin = false;
  try { admin = request.headers.get("x-admin-key") === env.adminKey(); } catch { admin = false; }
  if (!admin && !(await keyOk(request, "ingest"))) return new Response(null, { status: 401 });
  const { email, at, id } = (await request.json().catch(() => ({}))) as { email?: string; at?: string; id?: string };
  if (!email) return new Response(null, { status: 400 });
  await ensureSchema();
  const r = await recordMilestone({ type: "test_finished", email, at, ext_id: id, source: "test" });
  return new Response(JSON.stringify(r), { status: r.ok ? 200 : 400, headers: { "content-type": "application/json" } });
};
