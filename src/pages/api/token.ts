import type { APIRoute } from "astro";
import { sql } from "../../lib/db";
import { viewerToken, hostToken, modToken } from "../../lib/livekit";
import { who } from "../../lib/room";
import { env } from "../../lib/env";

/**
 * LiveKit tokens.
 *   parent: { sid, t }  opens 15 minutes before the start; refused if removed, blocked, or the room is locked and they weren't in it
 *   host:   { sid, k }  publishes camera, mic and screen share
 *   mod:    { sid, k }  watches only
 */
export const POST: APIRoute = async ({ request }) => {
  const b = (await request.json().catch(() => ({}))) as { sid?: string; t?: string; k?: string };
  // Old links carried only the token: look the session up from it.
  let sid = b.sid ?? "";
  if (!sid && b.t) {
    const r = (await sql()`select session_id from registrations where join_token = ${b.t}`) as { session_id: string }[];
    sid = r[0]?.session_id ?? "";
  }
  const w = await who(sid, { t: b.t, k: b.k });
  if (!w) return json({ error: "This link isn't valid. Register again to get a fresh one." }, 404);
  if (!env.livekitReady()) return json({ error: "Video isn't set up yet (LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET)." }, 503);
  const s = w.session;
  if (w.role === "host") return json({ url: env.livekitUrl(), token: await hostToken(s.room_name, "host", s.host_name ?? "Host") });
  if (w.role === "mod") return json({ url: env.livekitUrl(), token: await modToken(s.room_name) });

  if (s.status === "ended") return json({ ended: true, replay: `/open-house/replay?t=${b.t}` }, 409);
  const opensAt = new Date(s.starts_at).getTime() - 15 * 60_000;
  if (Date.now() < opensAt && s.status !== "live") return json({ early: true, starts_at: s.starts_at }, 425);
  const p = (await sql()`select removed, blocked from room_people where registration_id = ${w.reg!.registration_id} and session_id = ${s.id}`) as any[];
  if (p[0]?.removed || p[0]?.blocked) return json({ error: "removed" }, 403);
  if (!p[0] && s.room_state?.locked) return json({ error: "locked" }, 423);
  const token = await viewerToken(s.room_name, w.reg!.registration_id, w.reg!.parent_first ?? "");
  return json({ url: env.livekitUrl(), token, status: s.status });
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
