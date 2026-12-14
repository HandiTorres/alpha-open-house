// Date and time lines for emails and pages, in Central time. No imports, so tests can load it.

export function whenLine(startsAt: string | Date, timeZone = "America/Chicago"): string {
  const d = new Date(startsAt);
  const day = d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone });
  const time = d
    .toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone })
    .toLowerCase()
    .replace(":00", "");
  const zone = timeZone === "America/Chicago" ? "Central" : timeZone;
  return `${day} at ${time} ${zone}`;
}

export function sessionVars(startsAt: string | Date, timeZone = "America/Chicago") {
  const d = new Date(startsAt);
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone }).toLowerCase().replace(":00", "");
  const date = d.toLocaleDateString("en-CA", { timeZone }); // YYYY-MM-DD
  return { session_when: whenLine(d, timeZone), session_date: date, session_time: `${time} Central` };
}
