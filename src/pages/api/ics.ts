import type { APIRoute } from "astro";
import { registrationByToken, sessionById } from "../../lib/db";
import { env } from "../../lib/env";

/** Add-to-calendar file for one registration (TEX-15924). The event links to their personal join link. */
export const GET: APIRoute = async ({ url }) => {
  const t = url.searchParams.get("t") ?? "";
  const reg = await registrationByToken(t);
  if (!reg) return new Response("Not found", { status: 404 });
  const s = await sessionById(reg.session_id);
  if (!s) return new Response("Not found", { status: 404 });
  const start = new Date(s.starts_at);
  const end = new Date(start.getTime() + s.duration_min * 60_000);
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const link = `${env.siteUrl()}/open-house/live/${s.id}?t=${t}`;
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Alpha Sports Academy Online//Open House//EN",
    "BEGIN:VEVENT",
    `UID:${reg.registration_id}@alpha-open-house`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${s.title}`,
    `DESCRIPTION:Join here: ${link}`,
    `URL:${link}`,
    "BEGIN:VALARM",
    "TRIGGER:-PT15M",
    "ACTION:DISPLAY",
    "DESCRIPTION:Open house starts in 15 minutes",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  return new Response(ics, {
    headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": 'attachment; filename="open-house.ics"' },
  });
};
