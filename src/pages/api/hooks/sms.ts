import type { APIRoute } from "astro";
import { createHmac } from "node:crypto";
import { ensureSchema, recordSms, safeEqual, smsStatus } from "../../../lib/track";

/**
 * Twilio-style SMS webhook (Twilio, or any provider that posts the same form fields).
 *  - Incoming text: set the number's "A message comes in" webhook to this URL.
 *  - Delivery receipts: send outbound texts with StatusCallback = this URL.
 * Signed with TWILIO_AUTH_TOKEN (X-Twilio-Signature). Without that token set, nothing is accepted.
 * Replies with empty TwiML so the provider sends nothing back on its own; Tessa or a person answers.
 */
const TWIML = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>';

export const POST: APIRoute = async ({ request }) => {
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!token) return new Response("TWILIO_AUTH_TOKEN not set", { status: 503 });
  const form = new URLSearchParams(await request.text());
  // Twilio signs the full public URL plus the sorted POST params.
  const publicUrl = (process.env.SMS_WEBHOOK_URL ?? request.url).trim();
  const data = publicUrl + [...form.keys()].sort().map((k) => k + (form.get(k) ?? "")).join("");
  const expected = createHmac("sha1", token).update(data).digest("base64");
  if (!safeEqual(request.headers.get("x-twilio-signature") ?? "", expected)) return new Response("bad signature", { status: 401 });

  await ensureSchema();
  const sid = form.get("MessageSid") ?? form.get("SmsSid") ?? "";
  const status = form.get("MessageStatus") ?? form.get("SmsStatus") ?? "";
  if (status && status !== "received" && !form.get("Body")) {
    // Delivery receipt for one of our texts.
    await smsStatus("twilio", sid, status);
    return new Response("ok");
  }
  await recordSms({
    provider: "twilio", provider_id: sid, direction: "in", phone: form.get("From"), our_number: form.get("To"),
    body: form.get("Body") ?? "", status: "received", raw: Object.fromEntries(form),
  });
  return new Response(TWIML, { headers: { "content-type": "text/xml" } });
};
