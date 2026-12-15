/**
 * The read-only questions anyone can ask the data, shared by /api/v1 and /mcp (Claude).
 * Same functions as the admin pages, so every surface gives the same answer.
 */
import { sessionById } from "./db";
import { sessionReport } from "./report";
import * as M from "./metrics";
import { normEmail, normPhone } from "./track";
import { sql } from "./db";

const range = (a: Record<string, unknown>, days = 30) => M.rangeFrom(new URLSearchParams(Object.entries(a).filter(([, v]) => typeof v === "string") as [string, string][]), days);
const dates = { from: { type: "string", description: "Start date YYYY-MM-DD (default: 30 days ago)" }, to: { type: "string", description: "End date YYYY-MM-DD, included (default: today)" } };

export type Tool = { name: string; description: string; inputSchema: Record<string, unknown>; run: (a: Record<string, any>) => Promise<unknown> };

export const TOOLS: Tool[] = [
  { name: "funnel", description: "The whole funnel for a date range: site visitors, open house sign-ups, showed up, stayed, placement test, shadow day, deposit, enrolled, with step rates and the biggest drop. Also email and text totals.",
    inputSchema: { type: "object", properties: { ...dates } }, run: (a) => M.funnel(range(a)) },
  { name: "signup_sources", description: "Where open house sign-ups came from (page or utm_source), and how many of each showed up.",
    inputSchema: { type: "object", properties: { ...dates } }, run: (a) => M.signupSources(range(a)) },
  { name: "open_houses", description: "Every live open house in the range: registered, came, show rate, stayed, stay rate, missed, replay, questions, test/shadow/call clicks.",
    inputSchema: { type: "object", properties: { ...dates } }, run: (a) => M.openHouses(range(a, 90)) },
  { name: "upcoming_open_houses", description: "Open houses on the calendar and how many families signed up for each.",
    inputSchema: { type: "object", properties: {} }, run: () => M.upcoming() },
  { name: "session_report", description: "One open house in depth: people in the room per minute, drop-off by slide, question topics, devices, each family's outcome.",
    inputSchema: { type: "object", properties: { id: { type: "string", description: "Session id, from open_houses" } }, required: ["id"] },
    run: async (a) => { const s = await sessionById(String(a.id ?? "")); return s ? sessionReport(s) : { error: "no session with that id" }; } },
  { name: "questions", description: "Questions parents asked in open houses, newest first. Optional topic: tuition_cost, academics_how_it_works, schedule_time, athletics_training, screen_time, ncaa_college, social_community, enrollment_next_steps, tech_setup, other.",
    inputSchema: { type: "object", properties: { ...dates, topic: { type: "string" } } }, run: (a) => M.questions(range(a, 90), a.topic ?? null) },
  { name: "emails", description: "Email performance: totals (sent, delivered, opened, clicked, bounced, complaints), each email by subject with rates, and the links people clicked.",
    inputSchema: { type: "object", properties: { ...dates } },
    run: async (a) => { const r = range(a); return { totals: await M.emailTotals(r), bySubject: await M.emailsBySubject(r), links: await M.emailLinks(r) }; } },
  { name: "texts", description: "Text messages: totals (families texted, reply rate, delivery, median wait for our reply, opt-outs, waiting on a person, what parents are saying) and the thread list. show: needs_person | replied | all | optout.",
    inputSchema: { type: "object", properties: { ...dates, show: { type: "string" }, q: { type: "string", description: "Search name, phone or words" } } },
    run: async (a) => ({ totals: await M.textTotals(range(a)), threads: (await M.textThreads(a.show ?? "needs_person", a.q ?? "")).slice(0, 100) }) },
  { name: "text_thread", description: "Every text with one family (by phone), with the read on each reply and the family's details.",
    inputSchema: { type: "object", properties: { phone: { type: "string" } }, required: ["phone"] },
    run: async (a) => { const p = normPhone(a.phone); return p ? M.textThread(p) : { error: "not a phone number" }; } },
  { name: "site", description: "Site analytics from our tracking script: visitors, visits, pageviews, top pages, sources, devices, places, clicks, daily visitors, and how many visitors signed up for an open house.",
    inputSchema: { type: "object", properties: { ...dates, site: { type: "string", description: "Only one site (as named in data-site)" } } }, run: (a) => M.siteSummary(range(a), a.site ?? null) },
  { name: "families", description: "Families who signed up, newest activity first. q searches name, email, phone. state: registered | live_full | live_partial | missed | replay_watched.",
    inputSchema: { type: "object", properties: { q: { type: "string" }, state: { type: "string" }, limit: { type: "number" } } },
    run: (a) => M.families({ q: a.q ?? "", state: a.state ?? null, limit: Math.min(Number(a.limit) || 100, 500) }) },
  { name: "family", description: "One family's full timeline: open houses, time in the room, questions, emails, texts, site visits, next steps. Pass id or email.",
    inputSchema: { type: "object", properties: { id: { type: "string" }, email: { type: "string" } } },
    run: async (a) => {
      let id = String(a.id ?? "");
      const e = normEmail(a.email);
      if (!id && e) id = (((await sql()`select id from registrants where email = ${e}`) as any[])[0]?.id) ?? "";
      return /^[0-9a-f-]{36}$/.test(id) ? (await M.family(id)) ?? { error: "not found" } : { error: "pass a family id or email" };
    } },
];

export const toolByName = (n: string) => TOOLS.find((t) => t.name === n);
