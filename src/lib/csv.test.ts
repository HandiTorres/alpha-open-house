import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCsv, stepFromStatus } from "./csv.ts";

test("reads quoted cells, commas and new lines inside quotes, skips blank rows", () => {
  const rows = parseCsv('Email,Status,Note\r\na@x.com,Enrolled,"Paid, in full"\n\n"b@x.com",deposit,"two\nlines"\n');
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { email: "a@x.com", status: "Enrolled", note: "Paid, in full" });
  assert.equal(rows[1].note, "two\nlines");
});

test("CRM status words map to our steps", () => {
  assert.equal(stepFromStatus("Enrolled"), "enrolled");
  assert.equal(stepFromStatus("paid not enrolled"), "deposit_paid");
  assert.equal(stepFromStatus("Application Submitted"), "applied");
  assert.equal(stepFromStatus("shadow-day booked"), "shadow_booked");
  assert.equal(stepFromStatus("weird"), null);
});
