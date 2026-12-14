import { test } from "node:test";
import assert from "node:assert/strict";
import { sessionVars, whenLine } from "./when.ts";

test("sessionVars gives the names the Resend automations read, in Central time", () => {
  // Wednesday Dec 16 2026, 6:30 pm Central = 00:30 UTC on Dec 17
  const v = sessionVars("2026-12-17T00:30:00Z");
  assert.equal(v.session_date, "2026-12-16");
  assert.equal(v.session_time, "6:30 pm Central");
  assert.equal(v.session_when, whenLine("2026-12-17T00:30:00Z"));
  assert.match(v.session_when, /^Wednesday, Dec 16 at 6:30 pm Central$/);
});
