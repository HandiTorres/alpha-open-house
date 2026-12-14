/**
 * The admin's session report, in the same shape the demo's admin page renders (window.DEMO.report),
 * built from Neon: registrations, presence ticks, slide marks, questions, panel and button clicks.
 */
import { sql, type SessionRow } from "./db";
import { lobbyFor } from "./lobby";

const LABEL: Record<string, string> = {
  tuition_cost: "Cost", academics_how_it_works: "Academics", schedule_time: "Schedule", athletics_training: "Athletics",
  screen_time: "Screen time", ncaa_college: "NCAA", social_community: "Community", enrollment_next_steps: "Enrollment",
  tech_setup: "Tech", other: "Other",
};
const STATE: Record<string, string> = {
  live_full: "Stayed to the end", live_partial: "Left early", missed: "Missed", replay_watched: "Watched the replay",
  registered: "Registered", dropped: "Dropped",
};

export async function sessionList() {
  return (await sql()`
    select s.id, s.title, s.starts_at, s.status, s.kind, s.host_name, s.host_key, s.mod_key,
      (select count(*)::int from registrations r where r.session_id = s.id and r.state <> 'dropped') as registered
    from sessions s where s.status <> 'cancelled' order by s.starts_at desc limit 40`) as any[];
}

export async function sessionReport(s: SessionRow) {
  const id = s.id;
  const one = async (q: Promise<unknown>) => ((await q) as any[])[0] ?? {};
  const reg = await one(sql()`select count(*)::int as n from registrations where session_id = ${id} and state <> 'dropped'`);
  const ticks = (await sql()`select registration_id, count(*)::int as n, max(t_sec) as last, min(t_sec) as first
                             from presence_ticks where session_id = ${id} group by registration_id`) as any[];
  const joined = ticks.length;
  const avgMin = joined ? Math.round((ticks.reduce((a, t) => a + t.n, 0) * 15) / 60 / joined) : 0;
  const marks = (await sql()`select t_sec, slide, title from slide_marks where session_id = ${id} order by t_sec asc`) as any[];
  const lastT = ticks.reduce((a, t) => Math.max(a, t.last), 0);
  const offer = marks.find((m) => /tuition/i.test(m.title ?? ""));
  const atOffer = offer ? ticks.filter((t) => t.first <= offer.t_sec && t.last >= offer.t_sec).length : null;
  const stayedEnd = ticks.filter((t) => t.last >= lastT - 300).length;
  const qs = await one(sql()`select count(*)::int as n from messages where session_id = ${id} and kind = 'question'`);
  const clicks = (await sql()`select cta, count(distinct registration_id)::int as n from cta_clicks where session_id = ${id} group by cta`) as any[];
  const c = (k: string) => clicks.find((x) => x.cta === k)?.n ?? 0;
  const replay = await one(sql()`select count(*)::int as n from registrations where session_id = ${id} and replay_max_pct > 0`);
  const late = await one(sql()`select count(*)::int as n from room_people rp join sessions s on s.id = rp.session_id
                              where rp.session_id = ${id} and rp.joined_at > s.went_live_at + interval '5 minutes'`);

  // People in the room per minute.
  const perMin = (await sql()`select (t_sec / 60) as m, count(distinct registration_id)::int as n from presence_ticks
                               where session_id = ${id} group by 1 order by 1`) as any[];
  const curve: number[] = [];
  for (const r of perMin) curve[r.m] = r.n;
  for (let i = 0; i < curve.length; i++) curve[i] = curve[i] ?? 0;

  // Where parents left: whose last tick falls inside each slide's window (before the last 5 minutes).
  const drops: [string, number][] = marks.map((m, i) => {
    const end = marks[i + 1]?.t_sec ?? lastT + 15;
    return [m.title || `Slide ${m.slide}`, ticks.filter((t) => t.last >= m.t_sec && t.last < end && t.last < lastT - 300).length];
  });
  const slideDrops = drops.filter((d) => d[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 6);

  const topicRows = (await sql()`select coalesce(ai_topic, 'other') as t, count(*)::int as n from messages
                                 where session_id = ${id} and kind = 'question' group by 1 order by 2 desc`) as any[];
  const dev = (await sql()`select coalesce(device, 'desktop') as d, count(*)::int as n from room_people where session_id = ${id} group by 1`) as any[];
  const devTotal = dev.reduce((a, d) => a + d.n, 0) || 1;

  const families = (await sql()`
    select r.id, r.state, p.parent_first, p.parent_last, p.student_first, p.grade, p.sport,
      (select count(*)::int from presence_ticks t where t.registration_id = r.id) as ticks,
      (select count(*)::int from messages m where m.registration_id = r.id and m.kind = 'question') as questions,
      (select string_agg(distinct cta, ',') from cta_clicks c where c.registration_id = r.id) as clicks,
      r.replay_max_pct
    from registrations r join registrants p on p.id = r.registrant_id
    where r.session_id = ${id} and r.state <> 'dropped' order by r.created_at asc limit 500`) as any[];

  const leftover = (await sql()`select id, body, coalesce(ai_topic, 'other') as topic from messages
                                where session_id = ${id} and kind = 'question' and answer is null
                                  and q_state not in ('answered_live', 'hidden') order by created_at asc limit 100`) as any[];

  return {
    session: `${s.title} · ${new Date(s.starts_at).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} Central`,
    registered: reg.n ?? 0, joined, atOffer: atOffer ?? 0, stayedEnd, avgMin, questions: qs.n ?? 0,
    cost: c("panel:cost"), screen: c("panel:screen"), shadow: c("shadow"), test: c("test"), call: c("call"),
    replay: replay.n ?? 0, late: late.n ?? 0,
    curve: curve.length ? curve : [0], durationMin: Math.max(1, curve.length - 1),
    marks: marks.map((m) => [Math.round(m.t_sec / 60 * 100) / 100, m.title || `Slide ${m.slide}`]),
    slideDrops, topics: topicRows.map((t) => [LABEL[t.t] ?? t.t, t.n]),
    devices: dev.map((d) => [d.d === "phone" ? "Phone" : d.d === "tablet" ? "Tablet" : "Laptop", Math.round((d.n / devTotal) * 100)]),
    readout: s.status === "ended" ? (s as any).readout ?? null : null,
    settings: { seen: true, thumbs: true, hands: true, answeredPublic: true, ...((s as any).room_state?.settings ?? {}) },
    lobby: lobbyFor((s as any).room_state),
    replayUrl: (s as any).recording_url ?? null,
    families: families.map((f) => {
      const cl = String(f.clicks ?? "");
      const next = cl.includes("shadow") ? "Shadow day booked" : cl.includes("test") ? "Placement test started" : cl.includes("call") ? "Admissions call"
        : f.state === "missed" ? (f.replay_max_pct > 0 ? `Watched the replay (${Math.round(f.replay_max_pct)}%)` : "Replay email") : f.state === "live_partial" ? "Replay email" : "Follow-up email";
      return [`${f.parent_first ?? "Parent"} ${f.parent_last ? f.parent_last[0] + "." : ""}`.trim(),
        `${f.student_first ?? "Athlete"} · ${f.grade ?? "?"} · ${f.sport ?? ""}`, STATE[f.state] ?? f.state,
        Math.round((f.ticks * 15) / 60), f.questions, next];
    }),
    leftover: leftover.map((q) => ({ id: q.id, text: q.body, topic: LABEL[q.topic] ?? q.topic })),
  };
}
