import type { APIRoute } from "astro";
import { who, snapshot, command } from "../../lib/room";

/**
 * The live room's one endpoint.
 *   GET  /api/room?sid=<session>&t=<join token>   (parent)   or  &k=<host or moderator key>
 *   POST /api/room  { sid, t | k, action, ... }
 * See src/lib/room.ts for the actions. Every change sends a LiveKit "sync" message; pages refetch.
 */
export const GET: APIRoute = async ({ url }) => {
  const w = await who(url.searchParams.get("sid") ?? "", { t: url.searchParams.get("t") ?? "", k: url.searchParams.get("k") ?? "" });
  if (!w) return json({ error: "This link isn't valid." }, 403);
  return json(await snapshot(w));
};

export const POST: APIRoute = async ({ request }) => {
  const b = (await request.json().catch(() => ({}))) as Record<string, any>;
  const w = await who(String(b.sid ?? ""), { t: b.t, k: b.k });
  if (!w) return json({ error: "Not allowed" }, 403);
  const out = await command(w, b);
  return json(out, out.error ? 400 : 200);
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
