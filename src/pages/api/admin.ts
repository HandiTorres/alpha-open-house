import type { APIRoute } from "astro";
import { sql, sessionById } from "../../lib/db";
import { sessionList, sessionReport } from "../../lib/report";
import { migrate, health } from "../../lib/setup";
import { env } from "../../lib/env";
import { parseLobby, dropOffBrandVideos } from "../../lib/lobby";

/**
 * Admin actions, header x-admin-key: ADMIN_KEY.
 *  create_session { id, title, starts_at (ISO), duration_min?, host_name? }  -> returns the host link
 *  cancel_session { id }
 *  drop_registration { registration_id }   (test sign-ups and banned: never counted, never emailed)
 */
/** Admin reads: ?action=sessions | report&sid=<id>. Key in the x-admin-key header. */
const keyOk = (request: Request) => {
  try {
    return request.headers.get("x-admin-key") === env.adminKey();
  } catch {
    return false; // ADMIN_KEY not set yet: nobody gets in
  }
};

export const GET: APIRoute = async ({ request, url }) => {
  if (!keyOk(request)) return new Response(null, { status: 401 });
  const action = url.searchParams.get("action");
  if (action === "health") return json(await health(url.searchParams.get("deep") === "1"));
  if (action === "sessions") {
    const rows = await sessionList();
    return json({
      sessions: rows.map((r) => ({
        id: r.id, title: r.title, starts_at: r.starts_at, status: r.status, kind: r.kind, host_name: r.host_name, registered: r.registered,
        host_link: `/open-house/host/${r.id}?k=${r.host_key}`, mod_link: `/open-house/host/${r.id}?k=${r.mod_key}`,
      })),
    });
  }
  if (action === "report") {
    const s = await sessionById(url.searchParams.get("sid") ?? "");
    if (!s) return json({ error: "not found" }, 404);
    return json(await sessionReport(s));
  }
  return json({ error: "unknown action" }, 400);
};

export const POST: APIRoute = async ({ request }) => {
  if (!keyOk(request)) return new Response(null, { status: 401 });
  const b = (await request.json().catch(() => ({}))) as Record<string, any>;

  if (b.action === "create_session") {
    const id = String(b.id ?? "").trim();
    if (!/^[a-z0-9-]{3,64}$/.test(id) || !b.starts_at) return json({ error: "id (a-z, 0-9, -) and starts_at required" }, 400);
    const kind = id === "on-demand" ? "on_demand" : "live";
    const [s] = (await sql()`
      insert into sessions (id, kind, title, starts_at, duration_min, host_name, room_name)
      values (${id}, ${kind}, ${String(b.title ?? "Alpha Sports Academy Online: live open house")}, ${b.starts_at},
              ${Number(b.duration_min) || 45}, ${b.host_name ?? null}, ${`oh-${id}`})
      returning id, host_key, mod_key`) as { id: string; host_key: string; mod_key: string }[];
    return json({
      ok: true,
      host_link: `${env.siteUrl()}/open-house/host/${s.id}?k=${s.host_key}`,
      mod_link: `${env.siteUrl()}/open-house/host/${s.id}?k=${s.mod_key}`,
    });
  }
  if (b.action === "cancel_session") {
    await sql()`update sessions set status = 'cancelled' where id = ${b.id}`;
    return json({ ok: true });
  }
  if (b.action === "migrate") {
    try {
      return json({ ok: true, tables: await migrate() });
    } catch (e) {
      return json({ error: String(e).slice(0, 300) }, 500);
    }
  }
  if (b.action === "replay_link") {
    // The replay families get in E4/E7: a YouTube link (unlisted is fine) or an .mp4. Empty clears it.
    if (!b.sid) return json({ error: "Pick a session first." }, 400);
    const url = String(b.url ?? "").trim();
    if (url && !/^https:\/\/\S+$/.test(url)) return json({ error: "Paste a full https link." }, 400);
    await sql()`update sessions set recording_url = ${url || null} where id = ${b.sid}`;
    return json({ ok: true, url: url || null });
  }
  if (b.action === "lobby") {
    if (!b.sid) return json({ error: "Pick a session first." }, 400);
    const parsed = parseLobby(String(b.text ?? ""));
    const checked = await dropOffBrandVideos(parsed.items);
    const items = checked.items;
    const skipped = [...parsed.skipped, ...checked.dropped];
    await sql()`update sessions set room_state = jsonb_set(coalesce(room_state, '{}'::jsonb), '{lobby}', ${JSON.stringify(items)}::text::jsonb) where id = ${b.sid}`;
    return json({ ok: true, items, skipped });
  }
  if (b.action === "room_setting") {
    // One of the room switches (seen status, thumbs up, raise hand, answers shown to everyone) for one session.
    const allowed = ["seen", "thumbs", "hands", "answeredPublic"];
    if (!allowed.includes(b.k)) return json({ error: "unknown setting" }, 400);
    await sql()`update sessions set room_state = jsonb_set(coalesce(room_state, '{}'::jsonb), '{settings}',
                coalesce(room_state->'settings', '{}'::jsonb) || ${JSON.stringify({ [b.k]: !!b.v })}::text::jsonb) where id = ${b.sid}`;
    return json({ ok: true });
  }
  if (b.action === "answer_leftover") {
    // An answer written in admin after the session: stored on the question for the follow-up email.
    await sql()`update messages set answer = ${String(b.text ?? "").slice(0, 1200)}, q_state = 'answered_text', answered_at = now()
                where id = ${b.id} and kind = 'question'`;
    return json({ ok: true });
  }
  if (b.action === "drop_registration") {
    await sql()`update registrations set state = 'dropped' where id = ${b.registration_id}`;
    return json({ ok: true });
  }
  return json({ error: "unknown action" }, 400);
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
