/**
 * Every number the admin pages, /api/v1 and /mcp show. One set of queries, so the three never disagree.
 * Dates: `from` and `to` are YYYY-MM-DD, `to` included. Times are stored in UTC.
 */
import { sql } from "./db";
import { MILESTONE_LABEL } from "./track";

export type Range = { from: string; to: string };

const day = (d: Date) => d.toISOString().slice(0, 10);
export function rangeFrom(params: URLSearchParams, days = 30): Range {
  const ok = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const to = ok(params.get("to")) ?? day(new Date());
  const from = ok(params.get("from")) ?? day(new Date(new Date(to).getTime() - (days - 1) * 86400000));
  return { from, to };
}
const lo = (r: Range) => `${r.from}T00:00:00Z`;
const hi = (r: Range) => new Date(new Date(`${r.to}T00:00:00Z`).getTime() + 86400000).toISOString();
const n = (rows: any[], k = "n") => Number(rows[0]?.[k] ?? 0);
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);

// ---------------- Overview ----------------
export async function funnel(r: Range) {
  const [a, b] = [lo(r), hi(r)];
  const site = (await sql()`select count(distinct vid)::int as visitors, count(distinct sid)::int as visits,
                             count(*) filter (where type = 'pageview')::int as pageviews
                            from site_events where at >= ${a} and at < ${b}`) as any[];
  const signups = (await sql()`select count(distinct registrant_id)::int as n from registrations
                               where created_at >= ${a} and created_at < ${b} and state <> 'dropped'`) as any[];
  // Open house block: families registered for open houses that started in the period.
  const oh = (await sql()`
    select count(*)::int as registered,
           count(*) filter (where r.state in ('live_full', 'live_partial'))::int as showed,
           count(*) filter (where r.state = 'live_full')::int as stayed,
           count(*) filter (where r.state = 'missed')::int as missed,
           count(*) filter (where r.state = 'replay_watched' or r.replay_max_pct > 0)::int as replay,
           count(distinct s.id) filter (where s.went_live_at is not null)::int as sessions_held
    from registrations r join sessions s on s.id = r.session_id
    where s.kind = 'live' and s.starts_at >= ${a} and s.starts_at < ${b} and r.state <> 'dropped'`) as any[];
  const clicks = (await sql()`select cta, count(distinct registration_id)::int as n from cta_clicks
                              where created_at >= ${a} and created_at < ${b} and cta in ('test', 'shadow', 'call') group by cta`) as any[];
  const ms = (await sql()`select type, count(distinct coalesce(registrant_id::text, email, phone))::int as n from milestones
                          where at >= ${a} and at < ${b} group by type`) as any[];
  const m = (t: string) => Number(ms.find((x) => x.type === t)?.n ?? 0);
  const c = (t: string) => Number(clicks.find((x) => x.cta === t)?.n ?? 0);
  const em = await emailTotals(r);
  const tx = await textTotals(r);
  const o = oh[0] ?? {};
  const steps = [
    { key: "site_visitors", label: "Site visitors", n: n(site, "visitors") },
    { key: "signups", label: "Signed up for an open house", n: n(signups) },
    { key: "registered", label: "Registered for an open house held in this period", n: Number(o.registered ?? 0) },
    { key: "showed", label: "Showed up live", n: Number(o.showed ?? 0) },
    { key: "stayed", label: "Stayed to the end", n: Number(o.stayed ?? 0) },
    { key: "test_started", label: MILESTONE_LABEL.test_started, n: m("test_started") },
    { key: "test_finished", label: MILESTONE_LABEL.test_finished, n: m("test_finished") },
    { key: "shadow_booked", label: MILESTONE_LABEL.shadow_booked, n: m("shadow_booked") },
    { key: "shadow_attended", label: MILESTONE_LABEL.shadow_attended, n: m("shadow_attended") },
    { key: "deposit_paid", label: MILESTONE_LABEL.deposit_paid, n: m("deposit_paid") },
    { key: "enrolled", label: MILESTONE_LABEL.enrolled, n: m("enrolled") },
  ];
  // Step rate = this step / the step before it. The biggest drop is the step to fix first.
  let worst: { from: string; to: string; rate: number } | null = null;
  const withRates = steps.map((s, i) => {
    const prev = i > 0 ? steps[i - 1] : null;
    const rate = prev && prev.n ? pct(s.n, prev.n) : null;
    if (prev && prev.n >= 5 && rate != null && (!worst || rate < worst.rate) && i > 1) worst = { from: prev.label, to: s.label, rate };
    return { ...s, rate };
  });
  return {
    range: r,
    steps: withRates,
    biggestDrop: worst,
    openHouses: { held: Number(o.sessions_held ?? 0), registered: Number(o.registered ?? 0), showed: Number(o.showed ?? 0),
      stayed: Number(o.stayed ?? 0), missed: Number(o.missed ?? 0), replay: Number(o.replay ?? 0),
      showRate: pct(Number(o.showed ?? 0), Number(o.registered ?? 0)) },
    roomClicks: { test: c("test"), shadow: c("shadow"), call: c("call") },
    milestones: Object.fromEntries(Object.keys(MILESTONE_LABEL).map((k) => [k, m(k)])),
    site: { visitors: n(site, "visitors"), visits: n(site, "visits"), pageviews: n(site, "pageviews") },
    emails: em,
    texts: tx,
  };
}

export async function signupSources(r: Range) {
  return (await sql()`
    select coalesce(nullif(p.source, ''), nullif(p.utm->>'utm_source', ''), 'direct') as source, count(distinct p.id)::int as signups,
           count(distinct p.id) filter (where exists (select 1 from registrations x where x.registrant_id = p.id and x.state in ('live_full', 'live_partial')))::int as showed
    from registrations r join registrants p on p.id = r.registrant_id
    where r.created_at >= ${lo(r)} and r.created_at < ${hi(r)} and r.state <> 'dropped'
    group by 1 order by 2 desc limit 20`) as any[];
}

// ---------------- Open houses ----------------
export async function openHouses(r: Range) {
  const rows = (await sql()`
    select s.id, s.title, s.starts_at, s.status, s.host_name,
      count(rg.id) filter (where rg.state <> 'dropped')::int as registered,
      count(rg.id) filter (where rg.state in ('live_full', 'live_partial'))::int as showed,
      count(rg.id) filter (where rg.state = 'live_full')::int as stayed,
      count(rg.id) filter (where rg.state = 'missed')::int as missed,
      count(rg.id) filter (where rg.state = 'replay_watched' or rg.replay_max_pct > 0)::int as replay,
      (select count(*)::int from messages m where m.session_id = s.id and m.kind = 'question') as questions,
      (select count(distinct registration_id)::int from cta_clicks c where c.session_id = s.id and c.cta = 'test') as test_clicks,
      (select count(distinct registration_id)::int from cta_clicks c where c.session_id = s.id and c.cta = 'shadow') as shadow_clicks,
      (select count(distinct registration_id)::int from cta_clicks c where c.session_id = s.id and c.cta = 'call') as call_clicks
    from sessions s left join registrations rg on rg.session_id = s.id
    where s.kind = 'live' and s.status <> 'cancelled' and s.starts_at >= ${lo(r)} and s.starts_at < ${hi(r)}
    group by s.id order by s.starts_at desc limit 100`) as any[];
  return rows.map((x) => ({ ...x, showRate: pct(x.showed, x.registered), stayRate: pct(x.stayed, x.showed) }));
}

export async function upcoming() {
  return (await sql()`
    select s.id, s.title, s.starts_at, s.host_name, s.status,
      (select count(*)::int from registrations r where r.session_id = s.id and r.state <> 'dropped') as registered
    from sessions s where s.kind = 'live' and s.status in ('scheduled', 'live') and s.starts_at > now() - interval '2 hours'
    order by s.starts_at asc limit 10`) as any[];
}

export async function questions(r: Range, topic?: string | null) {
  return (await sql()`
    select m.id, m.session_id, m.body, coalesce(m.ai_topic, 'other') as topic, m.q_state, m.answer, m.created_at,
           p.parent_first, p.student_first, p.grade, p.email
    from messages m left join registrations rg on rg.id = m.registration_id left join registrants p on p.id = rg.registrant_id
    where m.kind = 'question' and m.created_at >= ${lo(r)} and m.created_at < ${hi(r)}
      and (${topic ?? null}::text is null or coalesce(m.ai_topic, 'other') = ${topic ?? null})
    order by m.created_at desc limit 300`) as any[];
}

// ---------------- Emails ----------------
export async function emailTotals(r: Range) {
  const rows = (await sql()`
    select count(distinct email_id) filter (where type = 'sent')::int as sent,
           count(distinct email_id) filter (where type = 'delivered')::int as delivered,
           count(distinct email_id) filter (where type = 'opened')::int as opened,
           count(distinct email_id) filter (where type = 'clicked')::int as clicked,
           count(distinct email_id) filter (where type = 'bounced')::int as bounced,
           count(distinct email_id) filter (where type = 'complained')::int as complained
    from email_events where at >= ${lo(r)} and at < ${hi(r)}`) as any[];
  const t = rows[0] ?? {};
  const base = Number(t.delivered || t.sent || 0);
  return { sent: t.sent ?? 0, delivered: t.delivered ?? 0, opened: t.opened ?? 0, clicked: t.clicked ?? 0, bounced: t.bounced ?? 0,
    complained: t.complained ?? 0, openRate: pct(t.opened ?? 0, base), clickRate: pct(t.clicked ?? 0, base), bounceRate: pct(t.bounced ?? 0, t.sent ?? 0) };
}

export async function emailsBySubject(r: Range) {
  const rows = (await sql()`
    select coalesce(subject, '(no subject)') as subject,
           count(distinct email_id) filter (where type = 'sent')::int as sent,
           count(distinct email_id) filter (where type = 'delivered')::int as delivered,
           count(distinct email_id) filter (where type = 'opened')::int as opened,
           count(distinct email_id) filter (where type = 'clicked')::int as clicked,
           count(distinct email_id) filter (where type = 'bounced')::int as bounced,
           count(distinct email_id) filter (where type = 'complained')::int as complained,
           max(at) as last_at
    from email_events where at >= ${lo(r)} and at < ${hi(r)} group by 1 order by 2 desc, last_at desc limit 100`) as any[];
  return rows.map((x) => {
    const base = x.delivered || x.sent;
    return { ...x, openRate: pct(x.opened, base), clickRate: pct(x.clicked, base), clickToOpen: pct(x.clicked, x.opened) };
  });
}

export async function emailLinks(r: Range) {
  return (await sql()`select link, count(*)::int as clicks, count(distinct to_email)::int as people from email_events
                      where type = 'clicked' and link is not null and at >= ${lo(r)} and at < ${hi(r)}
                      group by link order by 2 desc limit 30`) as any[];
}

export async function emailRecent(limit = 60) {
  return (await sql()`select e.at, e.type, e.to_email, e.subject, e.link, p.parent_first, p.id as registrant_id
                      from email_events e left join registrants p on p.id = e.registrant_id
                      order by e.at desc limit ${limit}`) as any[];
}

// ---------------- Texts ----------------
export async function textTotals(r: Range) {
  const [a, b] = [lo(r), hi(r)];
  const t = ((await sql()`
    select count(*) filter (where direction = 'out')::int as sent,
           count(*) filter (where direction = 'out' and status = 'delivered')::int as delivered,
           count(*) filter (where direction = 'out' and status in ('failed', 'undelivered'))::int as failed,
           count(*) filter (where direction = 'in')::int as received,
           count(distinct phone) filter (where direction = 'out')::int as texted,
           count(distinct phone) filter (where direction = 'in')::int as replied
    from sms_messages where at >= ${a} and at < ${b}`) as any[])[0] ?? {};
  // Families we texted in the period who wrote back after our first text to them.
  const replied = ((await sql()`
    with firsts as (select phone, min(at) as first_out from sms_messages where direction = 'out' and at >= ${a} and at < ${b} group by phone)
    select count(*)::int as n from firsts f
    where exists (select 1 from sms_messages i where i.phone = f.phone and i.direction = 'in' and i.at > f.first_out)`) as any[])[0]?.n ?? 0;
  // How long a parent waits for us: each inbound text to our next text in that thread (median, minutes).
  const wait = ((await sql()`
    select percentile_cont(0.5) within group (order by mins) as median, count(*)::int as n from (
      select extract(epoch from (select min(o.at) from sms_messages o where o.phone = i.phone and o.direction = 'out' and o.at > i.at) - i.at) / 60 as mins
      from sms_messages i where i.direction = 'in' and i.at >= ${a} and i.at < ${b}
    ) w where mins is not null`) as any[])[0] ?? {};
  const optouts = ((await sql()`select count(*)::int as n from sms_optouts where at >= ${a} and at < ${b}`) as any[])[0]?.n ?? 0;
  const needs = await needsPersonCount();
  const intents = (await sql()`select coalesce(read->>'intent', 'not read yet') as intent, count(*)::int as n from sms_messages
                               where direction = 'in' and at >= ${a} and at < ${b} group by 1 order by 2 desc`) as any[];
  return {
    sent: t.sent ?? 0, delivered: t.delivered ?? 0, failed: t.failed ?? 0, received: t.received ?? 0,
    texted: t.texted ?? 0, repliedFamilies: replied, replyRate: pct(replied, t.texted ?? 0),
    deliveryRate: pct(t.delivered ?? 0, t.sent ?? 0), optouts, optoutRate: pct(optouts, t.texted ?? 0),
    medianReplyMinutes: wait.median != null ? Math.round(Number(wait.median)) : null, needsPerson: needs, intents,
  };
}

export async function needsPersonCount() {
  return ((await sql()`
    select count(distinct i.phone)::int as n from sms_messages i
    where i.direction = 'in' and i.handled_at is null and coalesce((i.read->>'needs_person')::boolean, true)
      and coalesce(i.read->>'intent', '') <> 'stop'
      and not exists (select 1 from sms_messages o where o.phone = i.phone and o.direction = 'out' and o.at > i.at)`) as any[])[0]?.n ?? 0;
}

/** One row per family phone. filter: 'needs_person' | 'all' | 'replied' | 'optout' */
export async function textThreads(filter = "all", q = "") {
  const rows = (await sql()`
    with t as (
      select phone, max(at) as last_at, count(*)::int as messages,
             count(*) filter (where direction = 'in')::int as inbound,
             (array_agg(direction order by at desc))[1] as last_dir,
             (array_agg(body order by at desc))[1] as last_body,
             (array_agg(read order by at desc) filter (where direction = 'in'))[1] as last_read,
             bool_or(direction = 'in' and handled_at is null and coalesce((read->>'needs_person')::boolean, true)
                     and coalesce(read->>'intent', '') <> 'stop') as open_in,
             max(registrant_id::text) as rid
      from sms_messages group by phone)
    select t.*, p.parent_first, p.parent_last, p.student_first, p.grade, p.sport, p.email,
           (select true from sms_optouts o where o.phone = t.phone) as opted_out
    from t left join registrants p on p.id::text = t.rid
    order by t.last_at desc limit 500`) as any[];
  const qq = q.trim().toLowerCase();
  return rows.filter((x) => {
    if (qq && ![x.phone, x.parent_first, x.parent_last, x.student_first, x.email, x.last_body].some((v) => String(v ?? "").toLowerCase().includes(qq))) return false;
    if (filter === "needs_person") return x.last_dir === "in" && x.open_in && !x.opted_out;
    if (filter === "replied") return x.inbound > 0;
    if (filter === "optout") return !!x.opted_out;
    return true;
  });
}

export async function textThread(phone: string) {
  const messages = (await sql()`select id, direction, body, status, sender, template, provider, at, read, handled_at, handled_by
                                 from sms_messages where phone = ${phone} order by at asc limit 1000`) as any[];
  const fam = (await sql()`select p.* from registrants p where p.mobile = ${phone} order by created_at desc limit 1`) as any[];
  const optout = (await sql()`select at, source from sms_optouts where phone = ${phone}`) as any[];
  return { phone, family: fam[0] ?? null, optedOut: optout[0] ?? null, messages };
}

// ---------------- Site ----------------
export async function siteSummary(r: Range, site?: string | null) {
  const [a, b] = [lo(r), hi(r)];
  const s = site ?? null;
  const tot = ((await sql()`
    select count(distinct vid)::int as visitors, count(distinct sid)::int as visits,
           count(*) filter (where type = 'pageview')::int as pageviews,
           count(distinct vid) filter (where type = 'identify')::int as identified
    from site_events where at >= ${a} and at < ${b} and (${s}::text is null or site = ${s})`) as any[])[0] ?? {};
  const pages = (await sql()`
    select coalesce(host, '') as host, path, count(*)::int as views, count(distinct vid)::int as visitors
    from site_events where type = 'pageview' and at >= ${a} and at < ${b} and (${s}::text is null or site = ${s})
    group by 1, 2 order by 3 desc limit 40`) as any[];
  const sources = (await sql()`
    with v as (select sid, (array_agg(coalesce(nullif(utm_source, ''), nullif(ref, ''), 'direct') order by at))[1] as source,
                      max(vid) as vid
               from site_events where at >= ${a} and at < ${b} and (${s}::text is null or site = ${s}) and sid is not null group by sid)
    select source, count(*)::int as visits, count(distinct vid)::int as visitors from v group by 1 order by 2 desc limit 25`) as any[];
  const devices = (await sql()`select coalesce(device, 'desktop') as device, count(distinct vid)::int as visitors from site_events
                               where at >= ${a} and at < ${b} and (${s}::text is null or site = ${s}) group by 1 order by 2 desc`) as any[];
  const places = (await sql()`select coalesce(country, '?') as country, coalesce(region, '') as region, count(distinct vid)::int as visitors
                              from site_events where at >= ${a} and at < ${b} and (${s}::text is null or site = ${s})
                              group by 1, 2 order by 3 desc limit 15`) as any[];
  const clicks = (await sql()`select label, count(*)::int as clicks, count(distinct vid)::int as visitors from site_events
                              where type = 'click' and at >= ${a} and at < ${b} and (${s}::text is null or site = ${s})
                              group by 1 order by 2 desc limit 25`) as any[];
  const daily = (await sql()`select to_char(date_trunc('day', at), 'YYYY-MM-DD') as day, count(distinct vid)::int as visitors,
                                    count(*) filter (where type = 'pageview')::int as pageviews
                             from site_events where at >= ${a} and at < ${b} and (${s}::text is null or site = ${s}) group by 1 order by 1`) as any[];
  const sites = (await sql()`select site, count(*)::int as events, max(at) as last_at from site_events group by 1 order by 3 desc`) as any[];
  // Visitors who later signed up for an open house (tied by the email they typed on a form).
  const converted = ((await sql()`
    select count(distinct e.vid)::int as n from site_events e
    where e.at >= ${a} and e.at < ${b} and (${s}::text is null or e.site = ${s}) and e.registrant_id is not null
      and exists (select 1 from registrations r where r.registrant_id = e.registrant_id)`) as any[])[0]?.n ?? 0;
  return {
    range: r, site: s, visitors: tot.visitors ?? 0, visits: tot.visits ?? 0, pageviews: tot.pageviews ?? 0,
    pagesPerVisit: tot.visits ? Math.round((tot.pageviews / tot.visits) * 10) / 10 : null,
    identified: tot.identified ?? 0, signedUp: converted, signupRate: pct(converted, tot.visitors ?? 0),
    pages, sources, devices, places, clicks, daily, sites,
  };
}

// ---------------- Families ----------------
export async function families(opts: { q?: string; state?: string | null; limit?: number } = {}) {
  const q = (opts.q ?? "").trim().toLowerCase();
  const like = `%${q}%`;
  const rows = (await sql()`
    select p.id, p.email, p.parent_first, p.parent_last, p.student_first, p.grade, p.sport, p.mobile, p.source, p.created_at,
           p.test_finished_at,
           lr.state as last_state, lr.session_id as last_session, s.starts_at as last_session_at,
           (select max(type) from milestones m where m.registrant_id = p.id and m.type = 'enrolled') as enrolled,
           (select string_agg(distinct type, ',') from milestones m where m.registrant_id = p.id) as steps,
           greatest(p.created_at,
             (select max(at) from email_events e where e.registrant_id = p.id),
             (select max(at) from sms_messages t where t.registrant_id = p.id),
             (select max(at) from site_events v where v.registrant_id = p.id),
             (select max(at) from milestones m2 where m2.registrant_id = p.id)) as last_activity
    from registrants p
    left join lateral (select r.state, r.session_id from registrations r where r.registrant_id = p.id and r.state <> 'dropped'
                       order by r.created_at desc limit 1) lr on true
    left join sessions s on s.id = lr.session_id
    where (${q} = '' or lower(coalesce(p.email, '') || ' ' || coalesce(p.parent_first, '') || ' ' || coalesce(p.parent_last, '') || ' ' ||
           coalesce(p.student_first, '') || ' ' || coalesce(p.mobile, '')) like ${like})
      and (${opts.state ?? null}::text is null or lr.state = ${opts.state ?? null})
    order by last_activity desc nulls last limit ${opts.limit ?? 300}`) as any[];
  return rows;
}

/** Everything we know about one family, as one timeline (newest first). */
export async function family(id: string) {
  const p = ((await sql()`select * from registrants where id = ${id}`) as any[])[0];
  if (!p) return null;
  const regs = (await sql()`
    select r.id, r.session_id, r.state, r.live_seconds, r.replay_max_pct, r.created_at, s.title, s.starts_at,
      (select count(*)::int from presence_ticks t where t.registration_id = r.id) as ticks,
      (select max(t_sec) from presence_ticks t where t.registration_id = r.id) as last_sec
    from registrations r join sessions s on s.id = r.session_id where r.registrant_id = ${id} order by s.starts_at desc`) as any[];
  const qs = (await sql()`select m.body, m.ai_topic, m.answer, m.created_at, m.session_id from messages m
                          join registrations r on r.id = m.registration_id where r.registrant_id = ${id} and m.kind = 'question' order by m.created_at`) as any[];
  const clicks = (await sql()`select c.cta, c.created_at, c.session_id from cta_clicks c join registrations r on r.id = c.registration_id
                              where r.registrant_id = ${id} order by c.created_at`) as any[];
  const emails = (await sql()`select type, subject, link, at from email_events where registrant_id = ${id} or to_email = ${p.email} order by at desc limit 300`) as any[];
  const texts = p.mobile ? ((await sql()`select direction, body, status, sender, at, read from sms_messages where phone = ${p.mobile} order by at desc limit 300`) as any[]) : [];
  const site = (await sql()`select type, site, path, label, ref, utm_source, device, at from site_events where registrant_id = ${id} order by at desc limit 300`) as any[];
  const steps = (await sql()`select type, source, at, props from milestones where registrant_id = ${id} or email = ${p.email} order by at desc`) as any[];
  const sent = (await sql()`select name, created_at, resend_status from events_out where email = ${p.email} order by created_at desc`) as any[];

  const STATE: Record<string, string> = { live_full: "stayed to the end", live_partial: "left early", missed: "missed it", replay_watched: "watched the replay", registered: "registered", dropped: "dropped" };
  const tl: { at: string; kind: string; text: string }[] = [];
  tl.push({ at: p.created_at, kind: "family", text: `First signed up${p.source ? ` (from ${p.source})` : ""}` });
  for (const r of regs) {
    tl.push({ at: r.created_at, kind: "open house", text: `Registered for ${r.title} (${new Date(r.starts_at).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} CT)` });
    if (r.ticks) tl.push({ at: r.starts_at, kind: "open house", text: `In the room ${Math.round((r.ticks * 15) / 60)} min, ${STATE[r.state] ?? r.state}` });
    else if (r.state === "missed" || r.state === "replay_watched") tl.push({ at: r.starts_at, kind: "open house", text: `Missed the live session${r.replay_max_pct > 0 ? `, watched ${Math.round(r.replay_max_pct)}% of the replay` : ""}` });
  }
  for (const q of qs) tl.push({ at: q.created_at, kind: "question", text: `Asked: “${q.body}”${q.answer ? ` (answered)` : ""}` });
  for (const c of clicks) tl.push({ at: c.created_at, kind: "button", text: `Clicked ${c.cta.replace("panel:", "panel ")}` });
  for (const e of emails) tl.push({ at: e.at, kind: "email", text: `${e.type[0].toUpperCase() + e.type.slice(1)}: ${e.subject ?? "(no subject)"}${e.link ? ` → ${e.link}` : ""}` });
  for (const t of texts) tl.push({ at: t.at, kind: "text", text: `${t.direction === "in" ? "Texted us" : `We texted${t.sender ? ` (${t.sender})` : ""}`}: “${String(t.body).slice(0, 200)}”` });
  for (const v of site.filter((v: any) => v.type !== "pageview").slice(0, 60)) tl.push({ at: v.at, kind: "site", text: v.type === "identify" ? `Gave their email on ${v.path}` : `Clicked “${v.label}” on ${v.path}` });
  const views = site.filter((v: any) => v.type === "pageview");
  for (const v of views.slice(0, 40)) tl.push({ at: v.at, kind: "site", text: `Viewed ${v.path}${v.utm_source ? ` (from ${v.utm_source})` : v.ref ? ` (from ${v.ref})` : ""}` });
  for (const m of steps) tl.push({ at: m.at, kind: "next step", text: `${MILESTONE_LABEL[m.type] ?? m.type} (${m.source})` });
  tl.sort((x, y) => new Date(y.at).getTime() - new Date(x.at).getTime());
  return { family: p, registrations: regs, questions: qs, emails, texts, site: { pageviews: views.length, events: site.length }, steps, sent, timeline: tl };
}
