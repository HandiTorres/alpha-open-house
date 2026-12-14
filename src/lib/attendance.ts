/**
 * Attendance rules for the Alpha Sports open house.
 *
 * Pure functions only (no database, no network) so the rules can be unit tested
 * and read by anyone. The states and timings were decided on Dec 4 2026
 * (TSA_Decisions.md, "Alpha Sports attendance states and sync"):
 *
 *   registered      signed up, session not classified yet
 *   live_full       was in the live room during the last 5 minutes
 *   live_partial    was in the live room, but left before the last 5 minutes
 *   missed          never in the live room (or only for a blip, see MIN_PRESENT_SEC)
 *   replay_watched  missed live, then watched at least half of the replay
 *   dropped         banned or a test sign-up (never counted, never emailed)
 *
 * Classification runs twice: 30 minutes after the session ends, and again at
 * 24 hours (replay views can move missed -> replay_watched in between).
 */

export const TICK_SEC = 15; // the viewer page sends a heartbeat every 15 seconds
export const FULL_TAIL_SEC = 5 * 60; // present in the last 5 minutes = stayed to the end
/** Below this much time in the room a visit counts as missed. A default, not a decision: confirm with Alejandro. */
export const MIN_PRESENT_SEC = 60;
export const REPLAY_WATCHED_PCT = 50;
export const FIRST_PASS_AFTER_END_MIN = 30;
export const FINAL_PASS_AFTER_END_H = 24;

export type AttendanceState =
  | "registered"
  | "live_full"
  | "live_partial"
  | "missed"
  | "replay_watched"
  | "dropped";

export interface ClassifyInput {
  /** Real length of the live session in seconds (ended_at - went_live_at), not the scheduled length. */
  liveLengthSec: number;
  /** Presence buckets for this registration: seconds after go-live, floored to TICK_SEC. */
  ticks: number[];
  /** Furthest point reached in the replay or on-demand video, 0 to 100. */
  replayMaxPct: number;
  /** Set when the registration was banned or is a test sign-up. */
  dropped?: boolean;
}

export interface ClassifyResult {
  state: Exclude<AttendanceState, "registered">;
  liveSeconds: number;
  firstSeenSec: number | null;
  lastSeenSec: number | null;
}

export function classify(input: ClassifyInput): ClassifyResult {
  const ticks = [...new Set(input.ticks)].filter((t) => t >= 0).sort((a, b) => a - b);
  const liveSeconds = ticks.length * TICK_SEC;
  const firstSeenSec = ticks.length ? ticks[0] : null;
  const lastSeenSec = ticks.length ? ticks[ticks.length - 1] : null;
  const base = { liveSeconds, firstSeenSec, lastSeenSec };

  if (input.dropped) return { state: "dropped", ...base };

  const attended = liveSeconds >= MIN_PRESENT_SEC;
  if (!attended) {
    const state = input.replayMaxPct >= REPLAY_WATCHED_PCT ? "replay_watched" : "missed";
    return { state, ...base };
  }

  const tailStart = Math.max(0, input.liveLengthSec - FULL_TAIL_SEC);
  // A tick at t covers [t, t + TICK_SEC), so a tick that ends inside the tail counts.
  const inTail = ticks.some((t) => t + TICK_SEC > tailStart);
  return { state: inTail ? "live_full" : "live_partial", ...base };
}

/** Which classification pass is due for a session, if any. */
export function passDue(
  session: { endedAt: Date | null },
  lastPass: { first: Date | null; final: Date | null },
  now: Date,
): "first" | "final" | null {
  if (!session.endedAt) return null;
  const since = now.getTime() - session.endedAt.getTime();
  if (!lastPass.final && since >= FINAL_PASS_AFTER_END_H * 3600_000) return "final";
  if (!lastPass.first && since >= FIRST_PASS_AFTER_END_MIN * 60_000) return "first";
  return null;
}

export interface CurvePoint {
  minute: number;
  present: number;
  pctOfJoined: number;
}

/**
 * Drop-off curve: how many registrations were in the room in each minute.
 * pctOfJoined is against everyone who joined at any point (the live audience),
 * so the curve starts near 100% and shows where people leave.
 */
export function dropOffCurve(ticksByRegistration: Map<string, number[]>, liveLengthSec: number): CurvePoint[] {
  const minutes = Math.max(1, Math.ceil(liveLengthSec / 60));
  const sets: Set<string>[] = Array.from({ length: minutes }, () => new Set());
  for (const [reg, ticks] of ticksByRegistration) {
    for (const t of ticks) {
      const m = Math.floor(t / 60);
      if (m >= 0 && m < minutes) sets[m].add(reg);
    }
  }
  const joined = [...ticksByRegistration.values()].filter((t) => t.length > 0).length;
  return sets.map((s, minute) => ({
    minute,
    present: s.size,
    pctOfJoined: joined ? Math.round((s.size / joined) * 1000) / 10 : 0,
  }));
}

export interface SlideMark {
  tSec: number;
  slide: number;
  title?: string;
}

export interface SlideRetention {
  slide: number;
  title?: string;
  startSec: number;
  endSec: number;
  presentAtStart: number;
  presentAtEnd: number;
  lost: number;
}

/** People in the room when each slide started vs when it ended: which slide loses parents. */
export function slideRetention(
  ticksByRegistration: Map<string, number[]>,
  marks: SlideMark[],
  liveLengthSec: number,
): SlideRetention[] {
  const sorted = [...marks].sort((a, b) => a.tSec - b.tSec);
  const presentAt = (sec: number) => {
    const bucket = Math.floor(sec / TICK_SEC) * TICK_SEC;
    let n = 0;
    for (const ticks of ticksByRegistration.values()) {
      // in the room if they have a tick within one bucket either side (heartbeats can be late)
      if (ticks.some((t) => Math.abs(t - bucket) <= TICK_SEC)) n++;
    }
    return n;
  };
  return sorted.map((m, i) => {
    const endSec = i + 1 < sorted.length ? sorted[i + 1].tSec : liveLengthSec;
    const presentAtStart = presentAt(m.tSec);
    const presentAtEnd = presentAt(Math.max(m.tSec, endSec - TICK_SEC));
    return {
      slide: m.slide,
      title: m.title,
      startSec: m.tSec,
      endSec,
      presentAtStart,
      presentAtEnd,
      lost: Math.max(0, presentAtStart - presentAtEnd),
    };
  });
}

export interface CountCheck {
  total: number;
  byState: Record<AttendanceState, number>;
  /** registered = live_full + live_partial + missed + replay_watched + dropped, once classified */
  balanced: boolean;
  /** still 'registered' after the final pass: flag these to Alejandro */
  unclassified: number;
}

export function countCheck(states: AttendanceState[], finalPassDone: boolean): CountCheck {
  const byState: Record<AttendanceState, number> = {
    registered: 0,
    live_full: 0,
    live_partial: 0,
    missed: 0,
    replay_watched: 0,
    dropped: 0,
  };
  for (const s of states) byState[s]++;
  const classified =
    byState.live_full + byState.live_partial + byState.missed + byState.replay_watched + byState.dropped;
  return {
    total: states.length,
    byState,
    balanced: classified + byState.registered === states.length,
    unclassified: finalPassDone ? byState.registered : 0,
  };
}

/** The Resend/PostHog event each state sends. Names match the events already built in Resend (Dec 4). */
export function eventForState(
  state: AttendanceState,
): "open_house.attended" | "open_house.missed" | "open_house.replay_watched" | null {
  switch (state) {
    case "live_full":
    case "live_partial":
      return "open_house.attended";
    case "missed":
      return "open_house.missed";
    case "replay_watched":
      return "open_house.replay_watched";
    default:
      return null;
  }
}

/**
 * Jelani's session unlocks when BOTH are true (Alejandro, Dec 3-4 2026):
 * the parent watched the open house (live, replay or on-demand) AND the athlete finished the test.
 * Whichever happens second sends it.
 */
export function jelaniUnlocked(watched: boolean, testFinished: boolean): boolean {
  return watched && testFinished;
}

export function watchedOpenHouse(state: AttendanceState, onDemandMaxPct = 0): boolean {
  return (
    state === "live_full" ||
    state === "live_partial" ||
    state === "replay_watched" ||
    onDemandMaxPct >= REPLAY_WATCHED_PCT
  );
}
