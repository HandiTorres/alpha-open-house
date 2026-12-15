import type { APIRoute } from "astro";
import { createHmac } from "node:crypto";
import { sql } from "../../../lib/db";
import { ensureSchema, normEmail, registrantFor, safeEqual } from "../../../lib/track";

/**
 * Resend webhook: every email event (sent, delivered, opened, clicked, bounced, complained, delayed, failed).
 * Set up in Resend > Webhooks with this URL; its signing secret goes in Vercel as RESEND_WEBHOOK_SECRET.
 * Opens and clicks only arrive when open and click tracking are on for the sending domain.
 */
export const POST: APIRoute = async ({ request }) => {
  const body = await request.text();
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return new Response("RESEND_WEBHOOK_SECRET not set", { status: 503 });
  const id = request.headers.get("svix-id") ?? "";
  const ts = request.headers.get("svix-timestamp") ?? "";
  const sigs = (request.headers.get("svix-signature") ?? "").split(" ").map((s) => s.split(",")[1]).filter(Boolean);
  if (!id || !ts || !sigs.length) return new Response("missing signature", { status: 401 });
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 600) return new Response("stale", { status: 401 });
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64");
  if (!sigs.some((s) => safeEqual(s, expected))) return new Response("bad signature", { status: 401 });

  let e: any;
  try { e = JSON.parse(body); } catch { return new Response("bad json", { status: 400 }); }
  const type = String(e?.type ?? "").replace(/^email\./, "").replace("delivery_delayed", "delayed");
  const d = e?.data ?? {};
  const to = normEmail(Array.isArray(d.to) ? d.to[0] : d.to);
  await ensureSchema();
  const rid = await registrantFor(to, null);
  await sql()`
    insert into email_events (hook_id, email_id, type, to_email, subject, link, registrant_id, at, raw)
    values (${id}, ${d.email_id ?? null}, ${type || "unknown"}, ${to}, ${d.subject ? String(d.subject).slice(0, 300) : null},
            ${d.click?.link ? String(d.click.link).slice(0, 1000) : null}, ${rid}, ${e.created_at ?? new Date().toISOString()}, ${body}::text::jsonb)
    on conflict (hook_id) do nothing`;
  return new Response("ok");
};
