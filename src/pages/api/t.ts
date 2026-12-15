import type { APIRoute } from "astro";
import { sql } from "../../lib/db";
import { deviceFrom, ensureSchema, isBot, normEmail, registrantFor } from "../../lib/track";

/** Site tracking beacon from /t.js (text/plain JSON, no cookies of ours needed, works from any site). */
const cut = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);
const hostOf = (u: unknown) => {
  try { return typeof u === "string" && u ? new URL(u).host : null; } catch { return null; }
};

export const POST: APIRoute = async ({ request }) => {
  const ua = request.headers.get("user-agent") ?? "";
  if (isBot(ua)) return new Response(null, { status: 204 });
  const text = await request.text();
  if (text.length > 4000) return new Response(null, { status: 413 });
  let p: any;
  try { p = JSON.parse(text); } catch { return new Response(null, { status: 400 }); }
  const type = ["pageview", "click", "identify"].includes(p?.type) ? p.type : null;
  const vid = cut(p?.vid, 64);
  if (!type || !vid) return new Response(null, { status: 400 });
  await ensureSchema();
  const email = type === "identify" ? normEmail(p.email) : null;
  const rid = email ? await registrantFor(email, null) : null;
  const u = p.utm ?? {};
  await sql()`
    insert into site_events (site, vid, sid, type, host, path, title, ref, utm_source, utm_medium, utm_campaign, utm_content,
                             label, email, device, country, region, registrant_id)
    values (${cut(p.site, 40) ?? "alpha"}, ${vid}, ${cut(p.sid, 64)}, ${type}, ${cut(p.host, 120)}, ${cut(p.path, 300)}, ${cut(p.title, 200)},
            ${hostOf(p.ref)}, ${cut(u.utm_source, 120)}, ${cut(u.utm_medium, 120)}, ${cut(u.utm_campaign, 120)}, ${cut(u.utm_content, 120)},
            ${cut(p.label, 80)}, ${email}, ${deviceFrom(ua)}, ${request.headers.get("x-vercel-ip-country")},
            ${request.headers.get("x-vercel-ip-country-region")}, ${rid})`;
  // Once a visitor tells us who they are, every earlier visit on that device belongs to the family too.
  if (rid) await sql()`update site_events set registrant_id = ${rid} where vid = ${vid} and registrant_id is null`;
  return new Response(null, { status: 204 });
};
