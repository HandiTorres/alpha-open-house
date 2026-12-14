import type { APIRoute } from "astro";
import { sql, type SessionRow } from "../../../lib/db";
import { classify, passDue, eventForState, jelaniUnlocked, watchedOpenHouse, type AttendanceState } from "../../../lib/attendance";
import { emit, deliver, whenLine, sessionVars, ctaVars, type OutEvent } from "../../../lib/events";
import { env } from "../../../lib/env";
import { chaptersFor, sessionReadout } from "../../../lib/ai";

/**
 * Runs every 10 minutes (vercel.json). For each ended session:
 *   end + 30 min: first pass, classify everyone, send attended / missed events
 *   end + 24 h:   final pass, re-classify (missed -> replay_watched), send replay_watched,
 *                 flag anyone still unclassified, write chapters and the readout
 * Also retries outbox rows that failed to reach Resend or PostHog.
 */
export const GET: APIRoute = async ({ request }) => {
  const secret = env.cronSecret();
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) return new Response(null, { status: 401 });
  const now = new Date();
  const report: Record<string, unknown>[] = [];

  const sessions = (await sql()`
    select * from sessions where kind = 'live' and status = 'ended' and (first_pass_at is null or final_pass_at is null)`) as (SessionRow & {
    first_pass_at: string | null;
    final_pass_at: string | null;
  })[];

  for (const s of sessions) {
    const due = passDue(
      { endedAt: s.ended_at ? new Date(s.ended_at) : null },
      { first: s.first_pass_at ? new Date(s.first_pass_at) : null, final: s.final_pass_at ? new Date(s.final_pass_at) : null },
      now,
    );
    if (!due) continue;
    const liveLengthSec = Math.max(60, (new Date(s.ended_at!).getTime() - new Date(s.went_live_at ?? s.starts_at).getTime()) / 1000);

    const regs = (await sql()`
      select r.id, r.state, r.replay_max_pct, r.join_token, p.email, p.id as registrant_id, p.test_finished_at, p.jelani_unlocked_at,
             coalesce(array_agg(t.t_sec) filter (where t.t_sec is not null), '{}') as ticks
      from registrations r join registrants p on p.id = r.registrant_id
      left join presence_ticks t on t.registration_id = r.id
      where r.session_id = ${s.id}
      group by r.id, p.id`) as {
      id: string;
      join_token: string;
      state: AttendanceState;
      replay_max_pct: number;
      email: string;
      registrant_id: string;
      test_finished_at: string | null;
      jelani_unlocked_at: string | null;
      ticks: number[];
    }[];

    const next = (await sql()`
      select id, starts_at from sessions where kind = 'live' and status = 'scheduled' and starts_at > now()
      order by starts_at limit 1`) as { id: string; starts_at: string }[];

    const counts: Record<string, number> = {};
    for (const r of regs) {
      if (r.state === "dropped") continue;
      const res = classify({ liveLengthSec, ticks: r.ticks, replayMaxPct: r.replay_max_pct });
      counts[res.state] = (counts[res.state] ?? 0) + 1;
      await sql()`
        update registrations set state = ${res.state}, live_seconds = ${res.liveSeconds},
          first_seen_sec = ${res.firstSeenSec}, last_seen_sec = ${res.lastSeenSec},
          classified_at = coalesce(classified_at, now()),
          reclassified_at = ${due === "final" ? now.toISOString() : null}
        where id = ${r.id}`;

      const name = eventForState(res.state);
      if (name) {
        // First pass sends attended or missed. Final pass only adds replay_watched (the outbox blocks repeats).
        if (due === "first" || name === "open_house.replay_watched") {
          await emit({
            name,
            email: r.email,
            registrationId: r.id,
            sessionId: s.id,
            payload: {
              session_id: s.id,
              source: "alpha-open-house",
              attendance: res.state,
              live_minutes: Math.round(res.liveSeconds / 60),
              percent_watched: r.replay_max_pct,
              next_when_line: next[0] ? whenLine(next[0].starts_at) : "",
              next_link: next[0] ? `${env.siteUrl()}/open-house?session=${next[0].id}` : `${env.siteUrl()}/open-house/watch`,
              // names the Resend automations read
              session_date: sessionVars(s.starts_at).session_date,
              replay_url: `${env.siteUrl()}/open-house/replay?t=${r.join_token}`,
              listen_url: `${env.siteUrl()}/open-house/replay?t=${r.join_token}#listen`,
              summary_url: `${env.siteUrl()}/open-house/replay?t=${r.join_token}#chapters`,
              next_session_when: next[0] ? whenLine(next[0].starts_at) : "",
              next_session_url: next[0] ? `${env.siteUrl()}/open-house?session=${next[0].id}` : `${env.siteUrl()}/open-house`,
              ...ctaVars(),
            },
          });
        }
      }

      if (!r.jelani_unlocked_at && jelaniUnlocked(watchedOpenHouse(res.state), !!r.test_finished_at)) {
        await sql()`update registrants set jelani_unlocked_at = now() where id = ${r.registrant_id}`;
        await emit({ name: "jelani.unlocked", email: r.email, registrationId: r.id, sessionId: s.id, payload: { session_id: s.id } });
      }
    }

    if (due === "first") {
      await sql()`update sessions set first_pass_at = now() where id = ${s.id}`;
    } else {
      await sql()`update sessions set final_pass_at = now(), first_pass_at = coalesce(first_pass_at, now()) where id = ${s.id}`;
      // Chapters for the replay page and a readout for the team. Both skip quietly without the AI key.
      const marks = (await sql()`select t_sec as "tSec", slide, title from slide_marks where session_id = ${s.id} order by t_sec`) as {
        tSec: number;
        slide: number;
        title: string;
      }[];
      if (!s.chapters && marks.length) {
        const ch = await chaptersFor(marks).catch(() => null);
        if (ch) await sql()`update sessions set chapters = ${JSON.stringify(ch)} where id = ${s.id}`;
      }
      const topics = await sql()`select ai_topic, count(*)::int as n from messages where session_id = ${s.id} and kind = 'question' group by 1 order by 2 desc`;
      const readout = await sessionReadout({ session: s.id, registered: regs.length, counts, liveLengthSec, topics }).catch(() => null);
      if (readout) await sql()`update sessions set readout = ${readout} where id = ${s.id}`;
    }
    report.push({ session: s.id, pass: due, counts });
  }

  // Retry outbox rows that didn't reach Resend or PostHog (not the ones skipped for a missing key).
  const retry = (await sql()`
    select id, name, email, registration_id, session_id, payload from events_out
    where (resend_status like 'error%' or posthog_status like 'error%') and created_at > now() - interval '2 days'
    limit 50`) as { id: number; name: OutEvent["name"]; email: string; registration_id: string; session_id: string; payload: OutEvent["payload"] }[];
  for (const e of retry) {
    await deliver(e.id, { name: e.name, email: e.email, registrationId: e.registration_id, sessionId: e.session_id, payload: e.payload });
  }

  return new Response(JSON.stringify({ ok: true, report, retried: retry.length }), { headers: { "content-type": "application/json" } });
};
