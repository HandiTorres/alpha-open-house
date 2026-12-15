import type { APIRoute } from "astro";
import { ensureSchema, keyOk, recordMilestone, MILESTONES } from "../../../lib/track";

/**
 * Next steps from other systems: the placement test, shadow day booking, the CRM (deposit, applied, enrolled).
 * POST with Authorization: Bearer <ingest key made in /admin/setup>. Body: one object or an array (up to 1,000):
 *   { "type": "test_started", "email": "parent@x.com", "phone": "+1...", "at": "2026-12-15T16:00:00Z",
 *     "id": "<the other system's id>", "source": "crm", "props": { ... } }
 * Types: see MILESTONES. Same type + source + id twice is stored once.
 */
export const POST: APIRoute = async ({ request }) => {
  if (!(await keyOk(request, "ingest"))) return json({ error: "ingest key required", types: MILESTONES }, 401);
  const b = await request.json().catch(() => null);
  const list = Array.isArray(b) ? b : b ? [b] : [];
  if (!list.length || list.length > 1000) return json({ error: "send 1 to 1,000 events" }, 400);
  await ensureSchema();
  let saved = 0, duplicates = 0;
  const errors: { index: number; error?: string }[] = [];
  for (const [i, e] of list.entries()) {
    const r = await recordMilestone({ ...e, ext_id: e.id ?? e.ext_id, source: e.source ?? "api" });
    if (!r.ok) errors.push({ index: i, error: r.error });
    else if (r.duplicate) duplicates++;
    else saved++;
  }
  return json({ ok: errors.length === 0, saved, duplicates, errors }, errors.length === list.length ? 400 : 200);
};

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
