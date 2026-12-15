import type { APIRoute } from "astro";
import { ensureSchema, keyOk, recordSms } from "../../../lib/track";

/**
 * Texts from any system (Tessa's number, SalesMessage, a script), in or out.
 * POST with Authorization: Bearer <ingest key made in /admin/setup>. Body: one object or an array (up to 500):
 *   { "direction": "in" | "out", "phone": "+15125550123", "body": "...", "at": "2026-12-15T16:00:00Z",
 *     "id": "<provider message id>", "provider": "tessa", "sender": "tessa" | "staff" | "auto", "status": "delivered",
 *     "template": "T3", "our_number": "+1..." }
 * Re-sending the same id updates status instead of adding a second row.
 */
export const POST: APIRoute = async ({ request }) => {
  if (!(await keyOk(request, "ingest"))) return json({ error: "ingest key required" }, 401);
  const b = await request.json().catch(() => null);
  const list = Array.isArray(b) ? b : b ? [b] : [];
  if (!list.length || list.length > 500) return json({ error: "send 1 to 500 texts" }, 400);
  await ensureSchema();
  const results = [];
  for (const t of list) {
    results.push(await recordSms({ ...t, provider_id: t.id ?? t.provider_id, provider: t.provider ?? "api", raw: t }));
  }
  const bad = results.map((r, i) => (r.ok ? null : { index: i, error: r.error })).filter(Boolean);
  return json({ ok: bad.length === 0, saved: results.filter((r) => r.ok).length, errors: bad }, bad.length && bad.length === list.length ? 400 : 200);
};

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
