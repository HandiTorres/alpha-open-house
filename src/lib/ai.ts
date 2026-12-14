/**
 * AI through the Trilogy AI gateway (TrueFoundry, run by Maat).
 * OpenAI-compatible: POST {TFY_BASE_URL}/chat/completions with "Authorization: Bearer <TFY_API_KEY>".
 * Model ids look like "gemini-group/gemini-4-neon". List what your key can use with GET {base}/models.
 *
 * Rules for every AI feature in this app:
 *  - AI helps the host and moderator; nothing AI writes reaches a parent without a person approving it,
 *    except the post-session chapters on the replay page (low risk, reviewed after).
 *  - Answers use ONLY the approved fact sheet (FACTS below). Anything not in it comes back as needs_human.
 *  - Parent-facing words never say "AI" or "chatbot".
 *  - If TFY_API_KEY is missing or the call fails, the feature switches off; the webinar keeps running.
 */
import { env } from "./env";
import { offBrand } from "./brand";

type Msg = { role: "system" | "user" | "assistant"; content: string };

export async function chat(messages: Msg[], opts: { model?: string; json?: boolean; maxTokens?: number } = {}) {
  const key = env.tfyKey();
  if (!key) return null;
  let res: Response;
  try {
    res = await fetch(`${env.tfyBaseUrl()}/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      model: opts.model ?? env.aiModelFast(),
      messages,
      // Gemini 4 Neon thinks before it answers, and thinking counts against max_tokens: keep plenty of room.
      max_tokens: Math.max(opts.maxTokens ?? 800, 2000),
      temperature: 0.2,
      ...(opts.json ? { response_format: { type: "json_object" } } : {}),
    }),
    signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    console.error("ai gateway unreachable", String(e).slice(0, 200));
    return null;
  }
  if (!res.ok) {
    console.error("ai gateway", res.status, (await res.text()).slice(0, 300));
    return null;
  }
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return data.choices?.[0]?.message?.content ?? null;
}

/**
 * The approved fact sheet. Fill from TSA_Canon.md / the open house script v5 once Arpan signs off.
 * Bracketed items are not confirmed: the AI must not state them.
 */
export const FACTS = `
- Alpha Sports Academy Online is a private online school for student athletes, part of Alpha School's family of schools.
- Academics take about two focused hours a day on a live call with a guide; mastery is set at 90%.
- Families use their own Mac or Windows laptop.
- Next step after the open house: book a free shadow day, or have the athlete take the free placement test.
- Tuition: [CONFIRM WITH ARPAN]. Start dates: [CONFIRM]. Deposit and refund terms: [CONFIRM].
- Coursework is NCAA-eligible. The school isn't NCAA-accredited.
`.trim();

export const TOPICS = [
  "tuition_cost",
  "academics_how_it_works",
  "schedule_time",
  "athletics_training",
  "screen_time",
  "ncaa_college",
  "social_community",
  "enrollment_next_steps",
  "tech_setup",
  "other",
] as const;

export interface QuestionTriage {
  topic: (typeof TOPICS)[number];
  duplicate_of_index: number | null; // index into the open questions we passed in
  draft_answer: string | null; // null when the facts don't cover it
  needs_human: boolean;
}

/** For the moderator queue: topic, duplicate detection and a draft answer from the fact sheet only. */
export async function triageQuestion(question: string, openQuestions: string[]): Promise<QuestionTriage | null> {
  const out = await chat(
    [
      {
        role: "system",
        content:
          `You help a moderator during a live school open house for parents of student athletes.\n` +
          `Return JSON: {"topic": one of ${JSON.stringify(TOPICS)}, "duplicate_of_index": number|null, ` +
          `"draft_answer": string|null, "needs_human": boolean}.\n` +
          `Draft answers use ONLY these facts. If the facts don't answer it, or it touches a bracketed item, ` +
          `set draft_answer null and needs_human true. Two short sentences max, warm and plain, no hype, no em dashes.\n` +
          `The school is Alpha Sports Academy Online. Never mention Texas Sports Academy or TSA, even if the parent does.\n` +
          `FACTS:\n${FACTS}`,
      },
      {
        role: "user",
        content: `Open questions so far:\n${openQuestions.map((q, i) => `${i}. ${q}`).join("\n") || "(none)"}\n\nNew question: ${question}`,
      },
    ],
    { json: true, maxTokens: 300 },
  );
  if (!out) return null;
  const parsed = parseJson<QuestionTriage>(out);
  if (!parsed) console.error("ai triage: not JSON", out.slice(0, 200));
  if (parsed && offBrand(parsed.draft_answer)) { parsed.draft_answer = null; parsed.needs_human = true; } // never draft a TSA answer
  return parsed;
}

/** Models often wrap JSON in ```json fences or add a line before it: take the first {...} block. */
export function parseJson<T>(out: string): T | null {
  const s = out.replace(/```(?:json)?/gi, "");
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try {
    return JSON.parse(s.slice(a, b + 1)) as T;
  } catch {
    return null;
  }
}

/** For the admin setup card: is the key good, does the gateway list our model, does a tiny call work? */
export async function aiCheck() {
  const key = env.tfyKey();
  if (!key) return { ok: false, step: "key", detail: "TFY_API_KEY not set" };
  const base = env.tfyBaseUrl();
  try {
    const m = await fetch(`${base}/models`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) });
    const mt = await m.text();
    const ids = [...mt.matchAll(/"id"\s*:\s*"([^"]+)"/g)].map((x) => x[1]);
    const want = env.aiModelFast();
    const r = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ model: want, messages: [{ role: "user", content: "Reply with the word OK." }], max_tokens: 2000 }),
      signal: AbortSignal.timeout(20_000),
    });
    const rt = await r.text();
    return {
      ok: r.ok, step: "chat", models_status: m.status, model: want, model_listed: ids.includes(want),
      similar: ids.filter((i) => /neon|astra/i.test(i)).slice(0, 12), chat_status: r.status,
      reply: (() => { try { const c = JSON.parse(rt).choices?.[0]; return { text: c?.message?.content ?? null, finish: c?.finish_reason }; } catch { return rt.slice(0, 200); } })(),
    };
  } catch (e) {
    return { ok: false, step: "network", detail: String(e).slice(0, 200) };
  }
}

/** After the session: replay chapters from the host's slide clicks plus the transcript, if there is one. */
export async function chaptersFor(
  slideMarks: { tSec: number; slide: number; title?: string }[],
  transcript?: string,
): Promise<{ t_sec: number; title: string }[] | null> {
  const out = await chat(
    [
      {
        role: "system",
        content:
          `Make replay chapters for a recorded school open house. Return JSON {"chapters":[{"t_sec":number,"title":string}]}. ` +
          `6 to 12 chapters, titles are what a parent would search for ("How tuition works", "A real student's week"), ` +
          `max 6 words, no em dashes. Use the slide times as anchors.`,
      },
      {
        role: "user",
        content: `Slides:\n${slideMarks.map((m) => `${m.tSec}s slide ${m.slide} ${m.title ?? ""}`).join("\n")}\n\n` +
          (transcript ? `Transcript:\n${transcript.slice(0, 60_000)}` : "(no transcript)"),
      },
    ],
    { json: true, model: env.aiModel(), maxTokens: 800 },
  );
  if (!out) return null;
  try {
    return parseJson<{ chapters: { t_sec: number; title: string }[] }>(out)?.chapters ?? null;
  } catch {
    return null;
  }
}

/** One-paragraph readout for the host after each session (shown in admin, not sent to parents). */
export async function sessionReadout(stats: Record<string, unknown>): Promise<string | null> {
  return chat(
    [
      {
        role: "system",
        content:
          "Write a 4 to 6 sentence readout of one live open house for the team: show-up, where people left " +
          "(name the slide), top question topics, and one thing to change next session. Plain words, numbers as given, " +
          "no em dashes, no guessing beyond the data.",
      },
      { role: "user", content: JSON.stringify(stats) },
    ],
    { model: env.aiModel(), maxTokens: 400 },
  );
}
