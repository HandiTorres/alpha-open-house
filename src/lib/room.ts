/**
 * Alpha Live room: the server side of the screens in public/demo.
 *
 * The browser UI (public/demo/app.js) renders one state object. In the demo that object lives in
 * localStorage; here it is built from Neon for each role by snapshot(), and every change goes through
 * command(). After a change the server sends one LiveKit data message ("sync") and every open page
 * refetches its snapshot, so nothing depends on clients trusting each other.
 *
 *   parent    -> sees the stage, their own questions, answers marked for everyone, their own person row
 *   host, mod -> see everything: people, every question with the family's context, backstage chat
 */
import { sql, sessionById, liveSecond, type SessionRow } from "./db";
import { lobbyFor } from "./lobby";
import { offBrand, OFF_BRAND_NOTE, hasPlaceholder, PLACEHOLDER_NOTE } from "./brand";
import { broadcast, setCanSpeak, muteParent, removeParent, startRecording, stopRecording } from "./livekit";
import { triageQuestion } from "./ai";

export type Role = "viewer" | "host" | "mod";
export type Who = { role: Role; session: SessionRow & Extra; reg?: Reg };
type Extra = { mod_key: string; room_state: Record<string, any>; thumbs: number };
type Reg = {
  registration_id: string; session_id: string; parent_first: string | null; parent_last: string | null;
  student_first: string | null; grade: string | null; sport: string | null; us_state: string | null; email: string;
};

const DEFAULT_STATE = {
  scene: 0, layout: "both", mic: true, cam: true, sharing: false, rec: true, locked: false, qPaused: false,
  cta: null, spotlight: null, pushed: null,
  // Thumbs up and raise hand are cut (Alejandro, Dec 14 2026): the question box is how parents talk to the team.
  settings: { seen: true, thumbs: false, hands: false, answeredPublic: true, lockAfter: 15 },
};

const TOPIC_LABEL: Record<string, string> = {
  tuition_cost: "Cost", academics_how_it_works: "Academics", schedule_time: "Schedule", athletics_training: "Athletics",
  screen_time: "Screen time", ncaa_college: "NCAA", social_community: "Community", enrollment_next_steps: "Enrollment",
  tech_setup: "Tech", other: "Other",
};

const ordinal = (g: string | null) => {
  if (!g) return "";
  const n = parseInt(g, 10);
  if (!n || /[a-z]/i.test(g)) return g;
  return n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th");
};
const shortName = (first: string | null, last: string | null) => [first || "Parent", last ? last[0] + "." : ""].join(" ").trim();

/** Who is calling: a parent by their join token, or the host or moderator by the session's key. */
export async function who(sessionId: string, auth: { t?: string; k?: string }): Promise<Who | null> {
  const s = (await sessionById(sessionId)) as (SessionRow & Extra) | null;
  if (!s) return null;
  if (auth.k && auth.k === s.host_key) return { role: "host", session: s };
  if (auth.k && auth.k === s.mod_key) return { role: "mod", session: s };
  if (auth.t && auth.t.length >= 20) {
    const rows = (await sql()`
      select r.id as registration_id, r.session_id, p.parent_first, p.parent_last, p.student_first, p.grade,
             p.sport, p.us_state, p.email
      from registrations r join registrants p on p.id = r.registrant_id
      where r.join_token = ${auth.t} and r.session_id = ${sessionId}`) as Reg[];
    if (rows[0]) return { role: "viewer", session: s, reg: rows[0] };
  }
  return null;
}

/** The state object app.js renders, shaped like the demo's, filtered for the caller's role. */
export async function snapshot(w: Who) {
  const s = w.session;
  const st = { ...DEFAULT_STATE, ...(s.room_state ?? {}), settings: { ...DEFAULT_STATE.settings, ...(s.room_state?.settings ?? {}) } };
  const liveAt = s.went_live_at ? new Date(s.went_live_at).getTime() : null;
  const status = s.status === "live" ? "live" : s.status === "scheduled" ? "backstage" : "ended";

  const people = (await sql()`
    select rp.*, p.parent_first, p.parent_last, p.student_first, p.grade, p.sport, p.us_state,
           extract(epoch from (now() - rp.last_seen_at)) as idle_s
    from room_people rp join registrations r on r.id = rp.registration_id join registrants p on p.id = r.registrant_id
    where rp.session_id = ${s.id} order by rp.joined_at asc`) as any[];
  const person = (r: any) => ({
    id: r.registration_id, name: shortName(r.parent_first, r.parent_last), kid: r.student_first || "Their athlete",
    grade: ordinal(r.grade) || "?", sport: r.sport || "Sport not given", state: r.us_state || "", withAthlete: r.with_athlete,
    device: r.device || "desktop", joinedAt: new Date(r.joined_at).getTime(),
    late: !!liveAt && new Date(r.joined_at).getTime() - liveAt > 5 * 60_000,
    left: Number(r.idle_s) > 45, removed: r.removed, blocked: r.blocked, handRaised: r.hand_raised,
    invited: r.invited, onStage: r.on_stage, muted: r.muted,
  });

  const qrows = (await sql()`
    select m.*, p.parent_first, p.parent_last, p.student_first, p.grade, p.sport, p.us_state
    from messages m left join registrations r on r.id = m.registration_id left join registrants p on p.id = r.registrant_id
    where m.session_id = ${s.id} and m.kind = 'question' order by m.created_at asc limit 400`) as any[];
  const q = (r: any) => ({
    id: r.id, by: r.registration_id, name: shortName(r.parent_first, r.parent_last), kid: r.student_first || "Their athlete",
    grade: ordinal(r.grade) || "?", sport: r.sport || "Sport not given", state: r.us_state || "", text: r.body,
    topic: TOPIC_LABEL[r.ai_topic] ?? "New", draft: r.ai_draft, status: r.q_state, at: new Date(r.created_at).getTime(),
    dupOf: r.ai_duplicate_of, answer: r.answer, public: r.answer_public,
    answeredAt: r.answered_at ? new Date(r.answered_at).getTime() : null, order: Number(r.lane_order) || 0,
    readAt: r.read_at ? new Date(r.read_at).getTime() : null,
  });

  const votesRows = (await sql()`select registration_id, choice from poll_votes where session_id = ${s.id} and scene = ${st.scene}`) as any[];
  const opens = (await sql()`select cta, count(*)::int as n from cta_clicks where session_id = ${s.id} and cta like 'panel:%' group by cta`) as any[];
  const panelOpens: Record<string, number> = { cost: 0, screen: 0 };
  for (const o of opens) panelOpens[String(o.cta).slice(6)] = o.n;

  const base = {
    live: true, role: w.role, sessionId: s.id, title: s.title, hostName: s.host_name || "Your host", status,
    startsAt: new Date(s.starts_at).getTime(), liveAt, endedAt: s.ended_at ? new Date(s.ended_at).getTime() : null,
    scene: st.scene, layout: st.layout, mic: st.mic, cam: st.cam, sharing: st.sharing, rec: st.rec, locked: st.locked,
    qPaused: st.qPaused, cta: st.cta, spotlight: st.spotlight, pushed: st.pushed, settings: st.settings,
    thumbs: s.thumbs, panelOpens, lobby: lobbyFor(s.room_state), sim: false, seq: 1, serverNow: Date.now(),
  };

  if (w.role === "viewer") {
    const me = people.find((p) => p.registration_id === w.reg!.registration_id);
    const r = w.reg!;
    const self = {
      id: r.registration_id, name: [r.parent_first, r.parent_last].filter(Boolean).join(" ") || "Parent",
      kid: r.student_first || "your athlete", grade: ordinal(r.grade), sport: r.sport || "", state: r.us_state || "",
      withAthlete: me?.with_athlete ?? null,
    };
    // Poll: own answer plus anonymous counts.
    const votes: Record<string, number> = {};
    votesRows.forEach((v, i) => { votes[v.registration_id === r.registration_id ? r.registration_id : `v${i}`] = v.choice; });
    const spot = st.spotlight ? qrows.find((x) => x.id === st.spotlight) : null;
    return {
      ...base, me: self, joined: !!me,
      viewers: me ? [person(me)] : [],
      // Own questions with status, and answers the moderator marked for everyone (no names).
      questions: qrows
        .filter((x) => x.registration_id === r.registration_id || (st.settings.answeredPublic && x.answer_public && x.answer) || x.id === spot?.id)
        .map((x) => (x.registration_id === r.registration_id ? { ...q(x), draft: null } : { ...q(x), name: "", by: "other", draft: null })),
      votes, chat: [],
    };
  }

  const votes: Record<string, number> = {};
  for (const v of votesRows) votes[v.registration_id] = v.choice;
  const chat = (await sql()`
    select author, body, created_at from messages where session_id = ${s.id} and kind = 'chat' order by created_at asc limit 200`) as any[];
  return {
    ...base,
    viewers: people.map(person),
    questions: qrows.map(q),
    votes,
    chat: [{ from: "mod", text: "Backstage chat. Parents can't see this.", at: 0 }].concat(
      chat.map((c) => ({ from: c.author, text: c.body, at: new Date(c.created_at).getTime() })),
    ),
    links: w.role === "host" ? { mod: `/open-house/host/${s.id}?k=${s.mod_key}` } : undefined,
  };
}

async function patchState(id: string, patch: Record<string, unknown>) {
  await sql()`update sessions set room_state = coalesce(room_state, '{}'::jsonb) || ${JSON.stringify(patch)}::text::jsonb where id = ${id}`;
}

const sync = (s: SessionRow) => broadcast(s.room_name, "sync", { v: Date.now() }).catch(() => {});

const PATCHABLE = new Set(["mic", "cam", "sharing", "layout", "locked", "qPaused"]);

/** Every action from the UI. Returns { ok } or { error }. */
export async function command(w: Who, b: Record<string, any>): Promise<Record<string, unknown>> {
  const s = w.session;
  const id = s.id;
  const act = String(b.action ?? "");

  if (w.role === "viewer") {
    const reg = w.reg!.registration_id;
    const mine = (await sql()`select * from room_people where registration_id = ${reg} and session_id = ${id}`) as any[];
    const p = mine[0];
    if (p && (p.removed || p.blocked)) return { error: "removed" };
    switch (act) {
      case "join": {
        if (!p && s.room_state?.locked) return { error: "locked" };
        await sql()`
          insert into room_people (registration_id, session_id, with_athlete, device)
          values (${reg}, ${id}, ${!!b.withAthlete}, ${b.device === "phone" ? "phone" : b.device === "tablet" ? "tablet" : "desktop"})
          on conflict (registration_id, session_id) do update set with_athlete = excluded.with_athlete, last_seen_at = now()`;
        if (b.name) {
          const [first, ...rest] = String(b.name).trim().slice(0, 80).split(/\s+/);
          await sql()`update registrants set parent_first = ${first}, parent_last = coalesce(nullif(${rest.join(" ")}, ''), parent_last)
                      where id = (select registrant_id from registrations where id = ${reg})`;
        }
        if (b.pre) await ask(w, String(b.pre));
        await sync(s);
        return { ok: true };
      }
      case "beat": {
        if (!p) return { ok: true };
        await sql()`update room_people set last_seen_at = now() where registration_id = ${reg} and session_id = ${id}`;
        const t = s.status === "live" ? liveSecond(s) : null;
        if (t !== null) {
          await sql()`insert into presence_ticks (registration_id, session_id, t_sec, visible)
                      values (${reg}, ${id}, ${t}, ${b.visible !== false}) on conflict do nothing`;
        }
        return { ok: true };
      }
      case "ask":
        if (s.room_state?.qPaused) return { error: "paused" };
        await ask(w, String(b.text ?? ""));
        await sync(s);
        return { ok: true };
      case "thumb":
        if ((s.room_state?.settings?.thumbs ?? DEFAULT_STATE.settings.thumbs) === false) return { ok: true };
        await sql()`update sessions set thumbs = thumbs + 1 where id = ${id}`;
        await broadcast(s.room_name, "react", { e: "👍" }).catch(() => {});
        return { ok: true };
      case "hand":
        await sql()`update room_people set hand_raised = ${!!b.on} where registration_id = ${reg} and session_id = ${id}`;
        await sync(s);
        return { ok: true };
      case "stage": {
        if (b.op === "accept" && p?.invited) {
          await sql()`update room_people set on_stage = true, invited = false, hand_raised = false, muted = false
                      where registration_id = ${reg} and session_id = ${id}`;
          await setCanSpeak(s.room_name, reg, true).catch(() => {});
        } else if (b.op === "decline") {
          await sql()`update room_people set invited = false where registration_id = ${reg} and session_id = ${id}`;
        } else if (b.op === "leave") {
          await sql()`update room_people set on_stage = false where registration_id = ${reg} and session_id = ${id}`;
          await setCanSpeak(s.room_name, reg, false).catch(() => {});
        }
        await sync(s);
        return { ok: true };
      }
      case "panel":
      case "cta": {
        const name = act === "panel" ? `panel:${String(b.p).slice(0, 20)}` : String(b.p).slice(0, 40);
        await sql()`insert into cta_clicks (registration_id, session_id, cta, t_sec) values (${reg}, ${id}, ${name}, ${liveSecond(s)})`;
        return { ok: true };
      }
      case "vote": {
        const scene = Number(s.room_state?.scene ?? 0);
        await sql()`insert into poll_votes (session_id, scene, registration_id, choice) values (${id}, ${scene}, ${reg}, ${Number(b.i) || 0})
                    on conflict (session_id, scene, registration_id) do update set choice = excluded.choice`;
        await sync(s);
        return { ok: true };
      }
      case "read":
        await sql()`update messages set read_at = now() where session_id = ${id} and registration_id = ${reg} and answer is not null and read_at is null`;
        return { ok: true };
    }
    return { error: "unknown action" };
  }

  // Host and moderator.
  switch (act) {
    case "golive": {
      if (s.status === "live") return { ok: true };
      await sql()`update sessions set status = 'live', went_live_at = now() where id = ${id}`;
      let recording = false;
      if (s.room_state?.rec !== false) {
        try {
          const egressId = await startRecording(s.room_name, id);
          await sql()`update sessions set egress_id = ${egressId} where id = ${id}`;
          recording = true;
        } catch (e) {
          console.error("recording not started", String(e));
        }
      }
      // Never tell parents "Recorded" unless a recording actually started.
      if (!recording) await patchState(id, { rec: false });
      await sync(s);
      return { ok: true, recording, note: recording ? "" : "Live. Not recording: the storage bucket isn't set up yet (REC_S3_* in Vercel)." };
    }
    case "end":
      await sql()`update sessions set status = 'ended', ended_at = now() where id = ${id}`;
      await patchState(id, { cta: null, spotlight: null });
      if (s.egress_id) await stopRecording(s.egress_id).catch(() => {});
      await sync(s);
      return { ok: true };
    case "scene": {
      const i = Math.max(0, Number(b.i) || 0);
      await patchState(id, { scene: i, sharing: false });
      const t = liveSecond(s);
      if (t !== null) {
        await sql()`insert into slide_marks (session_id, t_sec, slide, title) values (${id}, ${t}, ${i + 1}, ${String(b.title ?? "").slice(0, 120)})
                    on conflict (session_id, t_sec) do update set slide = excluded.slide, title = excluded.title`;
      }
      await sql()`update sessions set current_slide = ${i + 1} where id = ${id}`;
      await sync(s);
      return { ok: true };
    }
    case "patch": {
      if (!PATCHABLE.has(b.key)) return { error: "not allowed" };
      await patchState(id, { [b.key]: b.value });
      await sync(s);
      return { ok: true };
    }
    case "rec": {
      const on = !!b.value;
      await patchState(id, { rec: on });
      let note = "";
      if (s.status === "live") {
        try {
          if (on && !s.egress_id) {
            const egressId = await startRecording(s.room_name, id);
            await sql()`update sessions set egress_id = ${egressId} where id = ${id}`;
          }
          if (!on && s.egress_id) {
            await stopRecording(s.egress_id);
            await sql()`update sessions set egress_id = null where id = ${id}`;
          }
        } catch (e) {
          note = "Recording needs the storage bucket set up (REC_S3_* in Vercel).";
        }
      }
      await sync(s);
      return { ok: true, note };
    }
    case "cta":
      await patchState(id, { cta: b.cta ?? null });
      await sync(s);
      return { ok: true };
    case "pushPanel":
      await patchState(id, { pushed: { k: String(b.p), at: Date.now() } });
      await sync(s);
      return { ok: true };
    case "spot":
      if (b.id) {
        const [m] = (await sql()`select text from messages where id = ${b.id} and session_id = ${id}`) as any[];
        if (m && offBrand(m.text)) return { error: "offbrand", note: `${OFF_BRAND_NOTE} Answer this one just to them, without the name.` };
      }
      await patchState(id, { spotlight: b.id ?? null });
      await sync(s);
      return { ok: true };
    case "setting": {
      const settings = { ...(s.room_state?.settings ?? DEFAULT_STATE.settings), [String(b.name)]: !!b.v };
      await patchState(id, { settings });
      await sync(s);
      return { ok: true };
    }
    case "q": {
      const ids = [String(b.id)];
      const dups = (await sql()`select id from messages where session_id = ${id} and ai_duplicate_of = ${b.id}`) as any[];
      if (b.op !== "move") ids.push(...dups.map((d) => d.id));
      for (const qid of ids) {
        if (b.op === "seen") await sql()`update messages set q_state = 'seen' where id = ${qid} and q_state = 'new'`;
        if (b.op === "hide") await sql()`update messages set q_state = 'hidden' where id = ${qid}`;
        if (b.op === "tohost") await sql()`update messages set q_state = 'live_queue', lane_order = ${Date.now()} where id = ${qid}`;
        if (b.op === "live") await sql()`update messages set q_state = 'answered_live', answered_at = now() where id = ${qid}`;
        if (b.op === "text") {
          const text = String(b.text ?? "").trim().slice(0, 1200);
          if (!text) return { error: "empty" };
          if (offBrand(text)) return { error: "offbrand", note: OFF_BRAND_NOTE };
          if (hasPlaceholder(text)) return { error: "placeholder", note: PLACEHOLDER_NOTE };
          if (b.pub) {
            const [m] = (await sql()`select text from messages where id = ${qid}`) as any[];
            if (m && offBrand(m.text)) return { error: "offbrand", note: `${OFF_BRAND_NOTE} The question names it, so answer just to them.` };
          }
          await sql()`update messages set q_state = 'answered_text', answer = ${text}, answer_public = ${!!b.pub}, answered_at = now()
                      where id = ${qid}`;
        }
      }
      if (b.op === "move") {
        const lane = (await sql()`select id, lane_order from messages where session_id = ${id} and q_state = 'live_queue' order by lane_order asc`) as any[];
        const i = lane.findIndex((x) => x.id === b.id);
        const j = i + (Number(b.d) || 0);
        if (i >= 0 && j >= 0 && j < lane.length) {
          await sql()`update messages set lane_order = ${lane[j].lane_order} where id = ${lane[i].id}`;
          await sql()`update messages set lane_order = ${lane[i].lane_order} where id = ${lane[j].id}`;
        }
      }
      if (b.op === "live" && s.room_state?.spotlight === b.id) await patchState(id, { spotlight: null });
      await sync(s);
      return { ok: true };
    }
    case "seenAll":
      await sql()`update messages set q_state = 'seen' where session_id = ${id} and kind = 'question' and q_state = 'new'`;
      await sync(s);
      return { ok: true };
    case "person": {
      const reg = String(b.id);
      const op = String(b.op);
      if (op === "invite") await sql()`update room_people set invited = true where registration_id = ${reg} and session_id = ${id}`;
      if (op === "lower") await sql()`update room_people set hand_raised = false where registration_id = ${reg} and session_id = ${id}`;
      if (op === "mute") {
        await sql()`update room_people set muted = not muted where registration_id = ${reg} and session_id = ${id}`;
        await muteParent(s.room_name, reg).catch(() => {});
      }
      if (op === "unstage") {
        await sql()`update room_people set on_stage = false, invited = false where registration_id = ${reg} and session_id = ${id}`;
        await setCanSpeak(s.room_name, reg, false).catch(() => {});
      }
      if (op === "remove" || op === "block") {
        await sql()`update room_people set removed = true, on_stage = false, blocked = ${op === "block"}
                    where registration_id = ${reg} and session_id = ${id}`;
        await removeParent(s.room_name, reg).catch(() => {});
      }
      await sync(s);
      return { ok: true };
    }
    case "chat": {
      const text = String(b.text ?? "").trim().slice(0, 600);
      if (!text) return { error: "empty" };
      await sql()`insert into messages (session_id, kind, body, status, author) values (${id}, 'chat', ${text}, 'visible', ${w.role})`;
      await sync(s);
      return { ok: true };
    }
  }
  return { error: "unknown action" };
}

/** A parent's question: stored first, then tagged with a topic, a duplicate link and a draft answer. */
async function ask(w: Who, raw: string) {
  const text = raw.trim().slice(0, 500);
  if (text.length < 2) return;
  const s = w.session;
  const [m] = (await sql()`
    insert into messages (session_id, registration_id, kind, body, status, t_sec)
    values (${s.id}, ${w.reg!.registration_id}, 'question', ${text}, 'pending', ${liveSecond(s)}) returning id`) as { id: string }[];
  const open = (await sql()`
    select id, body from messages where session_id = ${s.id} and kind = 'question' and ai_duplicate_of is null and id <> ${m.id}
    order by created_at asc limit 40`) as { id: string; body: string }[];
  const tri = await triageQuestion(text, open.map((q) => q.body)).catch(() => null);
  if (tri) {
    const dup = tri.duplicate_of_index !== null ? open[tri.duplicate_of_index]?.id ?? null : null;
    await sql()`update messages set ai_topic = ${tri.topic}, ai_draft = ${tri.draft_answer}, ai_duplicate_of = ${dup} where id = ${m.id}`;
  }
}
