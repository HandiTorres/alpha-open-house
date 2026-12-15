/** Small CSV reader (quotes, commas and new lines inside quotes). First row is the header, lowercased. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  if (rows.length < 2) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()])));
}

/** CRM status words to our step names. */
export function stepFromStatus(s: string): string | null {
  const v = s.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const map: Record<string, string> = {
    enrolled: "enrolled", enrollment: "enrolled", active: "enrolled", paid_enrolled: "enrolled",
    deposit: "deposit_paid", deposit_paid: "deposit_paid", paid: "deposit_paid", paid_not_enrolled: "deposit_paid", seat_held: "deposit_paid",
    applied: "applied", application: "applied", application_submitted: "applied", submitted: "applied",
    withdrawn: "withdrawn", withdrew: "withdrawn", cancelled: "withdrawn",
    shadow_booked: "shadow_booked", shadow_day_booked: "shadow_booked", shadow_attended: "shadow_attended", shadow_missed: "shadow_missed",
    call_booked: "call_booked", call_done: "call_done", test_started: "test_started", test_finished: "test_finished",
  };
  return map[v] ?? null;
}
