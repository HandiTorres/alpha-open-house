import type { APIRoute } from "astro";
import { sql, sessionById, liveSecond } from "../../lib/db";
import { webhookReceiver } from "../../lib/livekit";

/**
 * LiveKit Cloud webhook (set it in the LiveKit project: Settings > Webhooks > <SITE_URL>/api/livekit-webhook).
 * Backup truth for presence: a join or leave writes a tick even if the page's heartbeat was blocked.
 * egress_ended stores the recording location for the replay page.
 */
export const POST: APIRoute = async ({ request }) => {
  const body = await request.text();
  let event;
  try {
    event = await webhookReceiver().receive(body, request.headers.get("authorization") ?? undefined);
  } catch {
    return new Response(null, { status: 401 });
  }

  const identity = event.participant?.identity ?? "";
  const roomName = event.room?.name ?? event.egressInfo?.roomName ?? "";
  const [row] = (await sql()`select id from sessions where room_name = ${roomName}`) as { id: string }[];
  if (!row) return new Response(null, { status: 204 });
  const session = await sessionById(row.id);
  if (!session) return new Response(null, { status: 204 });

  if ((event.event === "participant_joined" || event.event === "participant_left") && identity.startsWith("reg_")) {
    const t = liveSecond(session);
    if (t !== null) {
      await sql()`insert into presence_ticks (registration_id, session_id, t_sec)
                  values (${identity.slice(4)}, ${session.id}, ${t}) on conflict do nothing`;
    }
  }

  if (event.event === "egress_ended" && event.egressInfo) {
    const file = event.egressInfo.fileResults?.[0];
    const location = file?.location || file?.filename;
    if (location) await sql()`update sessions set recording_url = coalesce(recording_url, ${location}) where id = ${session.id}`;
  }
  return new Response(null, { status: 204 });
};
