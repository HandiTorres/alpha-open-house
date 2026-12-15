/**
 * The read on every text a parent sends: what they want, what it's about, and whether a person needs to answer.
 * Runs in the 10-minute cron (and from the Texts page). STOP-type texts are read instantly without AI.
 * The read is for the team only; it never goes to a parent.
 */
import { sql } from "./db";
import { chat } from "./ai";

export const INTENTS = ["yes", "question", "book", "reschedule", "not_now", "not_interested", "wrong_person", "stop", "thanks", "other"] as const;
export const TOPICS = ["cost", "schedule", "academics", "athletics", "tech", "enrollment", "shadow_day", "placement_test", "open_house", "other"] as const;
export const INTENT_LABEL: Record<string, string> = {
  yes: "Yes / interested", question: "Has a question", book: "Wants to book", reschedule: "Needs a new time", not_now: "Not now",
  not_interested: "Not interested", wrong_person: "Wrong person", stop: "Asked to stop", thanks: "Thanks / ok", other: "Other",
  "not read yet": "Not read yet",
};

const SYSTEM = `You read text messages that parents send to Alpha Sports Academy Online (a private online school for student athletes).
Return JSON only: {"intent": one of ${JSON.stringify(INTENTS)}, "topic": one of ${JSON.stringify(TOPICS)},
"needs_person": true if a staff member should reply (questions, booking, complaints, anything unclear), false for "thanks", "ok", stop or wrong number,
"urgency": "now" | "today" | "whenever", "summary": one short plain sentence of what the parent wants (no names)}.`;

export async function readPendingTexts(limit = 25): Promise<number> {
  const rows = (await sql()`select id, phone, body, at from sms_messages where direction = 'in' and read is null order by at asc limit ${limit}`) as any[];
  let done = 0;
  for (const m of rows) {
    const ctx = (await sql()`select direction, body from sms_messages where phone = ${m.phone} and at <= ${m.at} order by at desc limit 6`) as any[];
    const thread = ctx.reverse().map((x) => `${x.direction === "in" ? "Parent" : "School"}: ${String(x.body).slice(0, 500)}`).join("\n");
    const out = await chat([{ role: "system", content: SYSTEM }, { role: "user", content: `Thread (last message is the one to read):\n${thread}` }], { json: true });
    let read: any = null;
    try {
      const j = JSON.parse(String(out ?? "").replace(/^```(?:json)?|```$/g, "").trim());
      read = {
        intent: (INTENTS as readonly string[]).includes(j.intent) ? j.intent : "other",
        topic: (TOPICS as readonly string[]).includes(j.topic) ? j.topic : "other",
        needs_person: j.needs_person !== false,
        urgency: ["now", "today", "whenever"].includes(j.urgency) ? j.urgency : "today",
        summary: String(j.summary ?? "").slice(0, 200),
      };
    } catch {
      read = null;
    }
    if (!read) continue; // AI off or failed: leave it for the next run; the thread still shows as "needs a person"
    await sql()`update sms_messages set read = ${JSON.stringify(read)}::text::jsonb, read_at = now() where id = ${m.id}`;
    done++;
  }
  return done;
}
