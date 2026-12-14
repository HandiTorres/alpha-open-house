import type { APIRoute } from "astro";
import { sql, registrationByToken, sessionById, liveSecond } from "../../lib/db";

/**
 * Every 15 seconds the viewer page posts { t, mode, visible, video_sec?, duration_sec? }.
 * live:      one presence row per 15-second bucket after go-live (the drop-off curve)
 * replay /
 * on_demand: one row per 15 seconds of video reached, plus the furthest percent
 * Idempotent: a late or repeated beat lands in the same bucket.
 */
export const POST: APIRoute = async ({ request }) => {
  const b = (await request.json().catch(() => ({}))) as {
    t?: string;
    mode?: "live" | "replay" | "on_demand";
    visible?: boolean;
    video_sec?: number;
    duration_sec?: number;
    cta?: string;
  };
  const reg = await registrationByToken(b.t ?? "");
  if (!reg) return new Response(null, { status: 404 });

  if (b.cta) {
    // A pushed button was clicked (e.g. shadow_day at minute 32).
    const session = await sessionById(reg.session_id);
    await sql()`insert into cta_clicks (registration_id, session_id, cta, t_sec)
                values (${reg.registration_id}, ${reg.session_id}, ${String(b.cta).slice(0, 40)}, ${session ? liveSecond(session) : null})`;
    return new Response(null, { status: 204 });
  }

  if (b.mode === "live") {
    const session = await sessionById(reg.session_id);
    if (!session || session.status !== "live") return new Response(null, { status: 204 });
    const t = liveSecond(session);
    if (t === null) return new Response(null, { status: 204 });
    await sql()`
      insert into presence_ticks (registration_id, session_id, t_sec, visible)
      values (${reg.registration_id}, ${reg.session_id}, ${t}, ${b.visible !== false})
      on conflict do nothing`;
    return new Response(null, { status: 204 });
  }

  if (b.mode === "replay" || b.mode === "on_demand") {
    const v = Math.max(0, Math.floor(Number(b.video_sec) || 0));
    const dur = Math.max(1, Math.floor(Number(b.duration_sec) || 1));
    const pct = Math.min(100, Math.round((v / dur) * 1000) / 10);
    await sql()`
      insert into watch_ticks (registration_id, mode, video_sec)
      values (${reg.registration_id}, ${b.mode}, ${Math.floor(v / 15) * 15})
      on conflict do nothing`;
    await sql()`update registrations set replay_max_pct = greatest(replay_max_pct, ${pct}) where id = ${reg.registration_id}`;
    return new Response(null, { status: 204 });
  }
  return new Response(null, { status: 400 });
};
