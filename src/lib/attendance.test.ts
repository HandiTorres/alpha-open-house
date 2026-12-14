import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classify,
  countCheck,
  dropOffCurve,
  eventForState,
  jelaniUnlocked,
  passDue,
  slideRetention,
  watchedOpenHouse,
  TICK_SEC,
} from "./attendance.ts";

const LEN = 45 * 60; // a 45-minute session
const range = (from: number, to: number) => {
  const out: number[] = [];
  for (let t = from; t < to; t += TICK_SEC) out.push(t);
  return out;
};

test("in the room through the last 5 minutes is live_full", () => {
  const r = classify({ liveLengthSec: LEN, ticks: range(0, LEN), replayMaxPct: 0 });
  assert.equal(r.state, "live_full");
  assert.equal(r.liveSeconds, LEN);
});

test("joined late but stayed to the end is still live_full", () => {
  const r = classify({ liveLengthSec: LEN, ticks: range(30 * 60, LEN), replayMaxPct: 0 });
  assert.equal(r.state, "live_full");
});

test("left at minute 20 is live_partial", () => {
  const r = classify({ liveLengthSec: LEN, ticks: range(0, 20 * 60), replayMaxPct: 0 });
  assert.equal(r.state, "live_partial");
  assert.equal(r.lastSeenSec, 20 * 60 - TICK_SEC);
});

test("left 6 minutes before the end is live_partial, 4 minutes before is live_full", () => {
  assert.equal(classify({ liveLengthSec: LEN, ticks: range(0, LEN - 6 * 60), replayMaxPct: 0 }).state, "live_partial");
  assert.equal(classify({ liveLengthSec: LEN, ticks: range(0, LEN - 4 * 60), replayMaxPct: 0 }).state, "live_full");
});

test("no ticks is missed; a 30-second blip is missed too", () => {
  assert.equal(classify({ liveLengthSec: LEN, ticks: [], replayMaxPct: 0 }).state, "missed");
  assert.equal(classify({ liveLengthSec: LEN, ticks: [0, 15], replayMaxPct: 0 }).state, "missed");
});

test("missed then watched half the replay is replay_watched", () => {
  assert.equal(classify({ liveLengthSec: LEN, ticks: [], replayMaxPct: 50 }).state, "replay_watched");
  assert.equal(classify({ liveLengthSec: LEN, ticks: [], replayMaxPct: 49 }).state, "missed");
});

test("attended live stays attended even if they also watched the replay", () => {
  assert.equal(classify({ liveLengthSec: LEN, ticks: range(0, 600), replayMaxPct: 100 }).state, "live_partial");
});

test("dropped wins over everything", () => {
  assert.equal(classify({ liveLengthSec: LEN, ticks: range(0, LEN), replayMaxPct: 0, dropped: true }).state, "dropped");
});

test("duplicate and negative ticks are ignored", () => {
  const r = classify({ liveLengthSec: LEN, ticks: [-15, 0, 0, 15, 15, 30, 45], replayMaxPct: 0 });
  assert.equal(r.liveSeconds, 4 * TICK_SEC);
});

test("passes: first at end+30m, final at end+24h, nothing before the end", () => {
  const end = new Date("2026-12-16T02:45:00Z");
  const none = { first: null, final: null };
  assert.equal(passDue({ endedAt: null }, none, new Date()), null);
  assert.equal(passDue({ endedAt: end }, none, new Date(end.getTime() + 10 * 60_000)), null);
  assert.equal(passDue({ endedAt: end }, none, new Date(end.getTime() + 31 * 60_000)), "first");
  assert.equal(
    passDue({ endedAt: end }, { first: new Date(), final: null }, new Date(end.getTime() + 25 * 3600_000)),
    "final",
  );
  assert.equal(passDue({ endedAt: end }, { first: new Date(), final: new Date() }, new Date(end.getTime() + 48 * 3600_000)), null);
});

test("drop-off curve counts people per minute against everyone who joined", () => {
  const m = new Map<string, number[]>([
    ["a", range(0, 10 * 60)],
    ["b", range(0, 5 * 60)],
    ["c", []],
  ]);
  const curve = dropOffCurve(m, 10 * 60);
  assert.equal(curve.length, 10);
  assert.equal(curve[0].present, 2);
  assert.equal(curve[0].pctOfJoined, 100);
  assert.equal(curve[7].present, 1);
  assert.equal(curve[7].pctOfJoined, 50);
});

test("slide retention shows which slide lost people", () => {
  const m = new Map<string, number[]>([
    ["a", range(0, 600)],
    ["b", range(0, 250)], // leaves during slide 2
  ]);
  const r = slideRetention(
    m,
    [
      { tSec: 0, slide: 1, title: "Promise" },
      { tSec: 120, slide: 2, title: "Demo" },
      { tSec: 300, slide: 3, title: "Tuition" },
    ],
    600,
  );
  assert.equal(r[0].lost, 0);
  assert.equal(r[1].lost, 1);
  assert.equal(r[2].presentAtStart, 1);
});

test("count check balances and flags leftovers after the final pass", () => {
  const c = countCheck(["live_full", "missed", "registered", "replay_watched", "dropped"], true);
  assert.equal(c.total, 5);
  assert.equal(c.balanced, true);
  assert.equal(c.unclassified, 1);
  assert.equal(countCheck(["registered"], false).unclassified, 0);
});

test("event names match the Resend events", () => {
  assert.equal(eventForState("live_full"), "open_house.attended");
  assert.equal(eventForState("live_partial"), "open_house.attended");
  assert.equal(eventForState("missed"), "open_house.missed");
  assert.equal(eventForState("replay_watched"), "open_house.replay_watched");
  assert.equal(eventForState("dropped"), null);
});

test("Jelani needs watched AND test finished", () => {
  assert.equal(jelaniUnlocked(true, false), false);
  assert.equal(jelaniUnlocked(false, true), false);
  assert.equal(jelaniUnlocked(watchedOpenHouse("live_partial"), true), true);
  assert.equal(jelaniUnlocked(watchedOpenHouse("missed", 60), true), true);
  assert.equal(jelaniUnlocked(watchedOpenHouse("missed", 10), true), false);
});
