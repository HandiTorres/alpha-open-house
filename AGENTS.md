> **Moved (Dec 15 2026).** This app now lives in [HandiTorres/alpha-sports-prototype](https://github.com/HandiTorres/alpha-sports-prototype) under `live/`, with this history. Vercel deploys from there. This repo is no longer connected to Vercel: changes pushed here do nothing.

# Alpha Sports open house: build spec for coding agents

Read this whole file before writing code. It wins over anything else you assume.

## What this is

Our own webinar software for the Alpha Sports Academy Online virtual open house. Arpan decided on Dec 10 2026 to build it instead of renting Demio or Zoom: off-the-shelf tools are poor, and ours gets our own drop-off tracking. Last season TSA ran webinars on Demio and attendance never came back into our data. Fixing that is the point of this build.

- Live open house: weekly, maybe twice (Wednesday and Saturday are the working guess), about 45 minutes, one host with slides, parents watching and asking questions.
- On-demand cut: about 25 to 30 minutes, watched any time after a short form.
- The only next steps we sell, in this order (Alejandro, Dec 14 2026): the athlete's free placement test first (it leads the funnel, with the education), then a free shadow day, then a call with admissions.

## Stack (decided)

- Astro 6.3 with server output, deployed on Vercel (Strata team). The `@astrojs/vercel` 10.x adapter is the one that supports Astro 6.
- Neon Postgres (Vercel Marketplace integration) through `@neondatabase/serverless`. Schema: `db/schema.sql`.
- LiveKit Cloud for live video (the same SDK TSA's Daily Call app uses). The host publishes camera, mic and screen share; parents only subscribe.
- Trilogy AI gateway (TrueFoundry) for AI: OpenAI-compatible at `https://tfy.promptlens.trilogy.com/chat/completions`, Bearer `TFY_API_KEY`, default model `gemini-group/gemini-4-neon`.
- Resend for email (the Alpha Sports account; events and automations already exist). PostHog for funnel analytics.

Taha's site (`alpha-academy-online-web`) is a static Astro build on S3 and CloudFront, so it can't run this. This app lives on its own and his pages link to `/open-house`. Same framework, so it can move into his repo later.

## How it works

```
/open-house                 sign-up: pick a time, name, athlete, grade, email, optional mobile + text consent
/open-house/registered?t=   you're set: when line, add to calendar (.ics), personal link
/open-house/live/<id>?t=    the live room: video, question box, pushed buttons, 15 s heartbeat
/open-house/host/<id>?key=  host console: camera, share slides, Go live, mark slides, push a button, question queue
/open-house/replay?t=       recording for people who registered (from our own follow-ups only)
/open-house/watch           on-demand: 3-field form, then the 25 to 30 minute cut
/admin/open-house?key=      scorecard per session: states, drop-off by minute and by slide, questions, clicks
/api/cron/classify          every 10 min: attendance at end + 30 min and end + 24 h, sends events, retries
/api/cron/reminders         every 5 min: day-before and hour-before events
/api/test-finished          the placement test calls this; records test_finished_at
```

`t` is a personal token per registration. Every view, beat and click ties back to one family.

## Tracking contract (do not change names without updating Resend)

Attendance states, decided Dec 4 2026 (logic in `src/lib/attendance.ts`, tested):

| State | Rule |
|---|---|
| registered | signed up, not classified yet |
| live_full | in the live room during the last 5 minutes |
| live_partial | in the room for at least 60 s, left before the last 5 minutes |
| missed | never in the room, or under 60 s (the 60 s floor is a default to confirm) |
| replay_watched | missed, then reached 50% of the replay |
| dropped | test sign-up or banned: never counted, never emailed |

Passes: first at end + 30 min, final at end + 24 h. Re-registering resets to registered. Count check: registered = live_full + live_partial + missed + replay_watched + dropped; anything still registered after the final pass gets flagged.

Events go through the `events_out` outbox (one per family per session, retried on failure) to Resend and PostHog:

`open_house.registered`, `open_house.day_before`, `open_house.hour_before`, `open_house.attended` {attendance, live_minutes}, `open_house.missed` {next_when_line, next_link}, `open_house.replay_watched` {percent_watched}.

No rewards or unlocks (Alejandro, Dec 14 2026): Jelani's mindset session is not a prize for the test or the shadow day. Families go on because the school is worth it. The `jelani_unlocked_at` column stays in the schema, unused.

Drop-off: the viewer page beats every 15 s; the host marks each slide (button or the N key). That gives drop-off by minute and by slide, plus LiveKit join and leave webhooks as backup.

## Tracking admin, API and Claude (Dec 15 2026)

This app's Neon database is the one home for every number about the open house funnel. PostHog only gets a copy. The admin pages, `/api/v1` and `/mcp` all read the same functions (`src/lib/metrics.ts` through `src/lib/tools.ts`), so they never disagree.

Tables (bottom of `db/schema.sql`; created on the first request by `ensureSchema()` in `src/lib/track.ts`; bump `SCHEMA_VERSION` when the schema changes): `email_events`, `sms_messages`, `sms_optouts`, `site_events`, `milestones`, `api_keys`, `imports`, `app_meta`.

| Source | Comes in at | Auth |
|---|---|---|
| Resend (sent, delivered, opened, clicked, bounced, complained) | `POST /api/hooks/resend` | Svix signature, `RESEND_WEBHOOK_SECRET` |
| Texts from Tessa's system, in and out | `POST /api/ingest/sms` (one or up to 500) | ingest key |
| Texts from our own Twilio number | `POST /api/hooks/sms` (incoming and status callbacks) | `TWILIO_AUTH_TOKEN` signature |
| Site visits (pageviews, clicks, email on forms) | `/t.js` posts to `/api/t` | none (public beacon, bots dropped) |
| Placement test, shadow day, call, deposit, applied, enrolled | `POST /api/ingest/event` (up to 1,000), or CSV in /admin/setup | ingest key |

Rows tie to a family by email, or by phone for texts. A visitor who types their email on any form gets all their earlier visits tied to the family. Same type + source + id is stored once, so systems can re-send safely.

Admin pages (open any /admin page once with `?k=ADMIN_KEY`; a 30-day cookie holds a hash of the key, never the key): `/admin` overview funnel with the biggest drop, `/admin/open-houses`, `/admin/emails`, `/admin/texts` (inbox with "waiting on a person" and the AI read on each reply: intent, topic, needs a person, one-line summary; read by the 10-minute cron), `/admin/texts/<phone>`, `/admin/site`, `/admin/families` and `/admin/families/<id>` (one timeline of everything), `/admin/setup` (what's connected, keys, URLs, CSV import). `/admin/open-house` still runs the sessions.

Keys: made in /admin/setup, shown once, only a hash stored. `read` keys open `/api/v1/*` and `/mcp`; `ingest` keys open `/api/ingest/*`. One key per person or system so any one can be turned off.

`src/middleware.ts` replaces Astro's checkOrigin: cross-site form posts are blocked everywhere except the webhooks, intake endpoints, beacon, API and MCP, which check their own keys or signatures.

## Rules for anything parents see

- Every fact must be confirmed. Unconfirmed items stay in [brackets] in code and never render to parents: tuition, deposit, start dates, grade range, the texting number.
- Never say AI, bot or chatbot to parents. AI only helps the host and moderator, and a person approves every answer.
- No em dashes. Plain, calm words. Invite, never chase. "Alpha Sports Academy Online", never Texas Sports Academy branding.
- Parents never see or hear Texas Sports Academy (Alejandro, Dec 9 and Dec 14 2026). `src/lib/brand.ts` enforces it on AI drafts, team answers, questions put on screen, lobby video titles (and YouTube titles and channels at save time) and replay chapters. Footage can show the school model, never the TSA name.
- Mobile first: most parents are on a phone. Every page needs a phone version as good as desktop.
- It has to look launch-ready, built on Arpan's site style (Plus Jakarta Sans 800 headings, Inter body, #F8F8F8, #0B0B1A, #0000EF, pill buttons). The final copy lives in Paper: "Alpha Sports open house: pages and flow for Arpan (Dec 3)".
- Text consent: mobile is optional, the box is unchecked by default, and we store the exact consent wording.

## Screens (the UI spec)

**Looks come from Paper.** The Paper file "Alpha Sports open house: pages and flow for Arpan (Dec 3)", page "5 · The live room", is the source of truth for how every screen looks: L1 Join, L2 Lobby before it starts (looping videos, set per session in admin; defaults in `src/lib/lobby.ts`; host audio stays muted for parents until live), L3/L4 Live on a phone, L5 Live on a laptop, H1 Host studio, M1 Moderator, A1 Admin report. Change the Paper artboard first, then match it in `public/demo/styles.css` (the "Paper alignment" block at the end) and `app.js`. Style: white parent pages, #0B0B1A ink, #0000EF blue, slate grays, Plus Jakarta Sans 800 headlines, Inter body, Geist Mono small labels, pill buttons, flat dark stage. Parents never get camera controls, and they don't see the host camera before the session starts.

**The map.** Paper page "0 · Every screen, in order (Dec 15)" shows every screen in the order a family meets it (before, live parent, host and moderator, after, next steps, you and Arpan). Its screens are copies: edit the working artboards on pages 2 to 5, then refresh the copy. Data plan (Dec 15): this app's Neon database is the one home for all open house data; PostHog only gets a copy (server events through `events_out`). Still to build: a read-only API at `/api/v1` with one key per person, a remote MCP at `/mcp` on the same app, and the all-sessions analytics page (Paper A2).

`public/demo/app.js` is the UI for every screen, in two modes: demo (fake data in localStorage) and live (window.ALPHA_LIVE set by `src/layouts/Room.astro`; state from `/api/room`, see `src/lib/room.ts`). Change a screen in that one file and both modes follow. Decisions baked into it (Dec 14 2026):

- Four roles: parent, host, moderator, admin. The moderator gets their own link (`?role=mod` on the host page, its own key) and works the question queue so the host never has to.
- The parent room has one way to talk to the team: the question box (Alejandro, Dec 14 2026). No thumbs up, no raise hand, no "what it costs" button (tuition is on the site and in the deck; we don't hide it, it just isn't a button). One info button stays: Screen time. No "Sent with [kid]'s grade and sport" line under the box: the moderator still sees grade and sport.
- Parent join: name prefilled from the registration, one question ("Is [kid] watching with you?"), an optional "anything you want us to cover", a sound test. Nothing else; we already have grade, sport and state.
- Before Go live: the promise, the three things they'll walk out with, the host's camera, and the question box open. No countdown loop.
- The deck lives in the app (no Google Slides): slides, polls, try-it scenes (90% rule, build your day, screen time unlock), clips and screen share. The host's slide change drives every viewer and logs the slide mark.
- Questions only, no parent chat. Other families never see a name. Each question carries the parent's kid, grade, sport and state.
- Question status for the parent: sent, 👀 seen (admin setting, on by default as a test), 🎙️ coming up live, ✅ answered. Typed answers can go to everyone (no name shown) or only the asker.
- Reactions: thumbs up and raise hand only. Raise hand lets the host invite a parent on stage with mic only.
- No AI answer box for parents. AI drafts answers for the moderator from the approved fact sheet; a person sends every one.
- Two panels open under the video without stopping it: What it costs, Screen time. The host can push a panel or a next-step button (shadow day, placement test, admissions call) to everyone.
- Host studio: run of show with planned times and an on-time or behind tag, speaker notes, mute, camera, screen share, layout (slides + camera, camera only, slides only), back and next (arrow keys), pause questions, spotlight a question on screen, recording, lock the room, end for everyone (two clicks), the host lane of questions the moderator sends, people controls (invite to talk, mute, camera off, remove, block), backstage chat.
- Phone: the stage stays pinned at the top while the page scrolls, grows to fit a try-it scene instead of cropping it, and the host camera moves to the top corner.
- Admin: sessions, the session report (the seven numbers, drop-off by minute and by slide, topics, devices, every family's state), families, questions (leftovers answered in the follow-up email), slides and scenes, emails and texts, settings.

## Phases (build in order, one at a time, check each before the next)

0. Setup. Accounts, env vars, `npm run db:migrate`. Done when `/open-house` lists a session you created.
1. Sign-up, registered page, reminders. Built. Left: final copy from Paper pages B and C, the host video, phone layout. Done when a real sign-up gets the Resend email with a working calendar file.
2. Live room. Built. Left: waiting screen polish, reconnects, phone layout, a co-host, a host login instead of the key link. Done when 5 people on phones watch a 10-minute dry run and the scorecard shows each of them correctly.
3. Recording, replay and on-demand. Partly built. Left: a recording bucket (Cloudflare R2 or S3) for LiveKit egress, the replay page's state-based buttons (Paper D), the on-demand form and player (Paper E). Done when a dry run's recording plays on the replay page and a replay view moves missed to replay_watched.
4. Reporting. Scorecard built. Left: charts, CSV export, a PostHog dashboard. Done when Alejandro can read one session's drop-off by slide in under a minute.
5. AI. Built behind TFY_API_KEY. Left: confirm the model ids with GET /models, get the fact sheet in `src/lib/ai.ts` signed off, add a transcript (egress audio to the gateway) for better chapters. Done when the moderator approves 3 drafted answers in a dry run.
6. Dry run, then the first real session.

## Commands

```
npm install
npm run db:migrate        # needs DATABASE_URL
npm run dev               # http://localhost:4321
npm test                  # attendance rules
npm run check             # types
npm run build
```

Local without Neon: run Postgres locally, set `LOCAL_PG=1` and `DATABASE_URL=postgres://postgres@localhost:5432/postgres`.

## Don'ts

- Never commit `.env` or paste keys into a chat. The TrueFoundry key stays in your shell or in Vercel env vars.
- Don't rename events, states or tables. The Resend automations and the scorecard read them.
- Don't let parents publish audio, video or data in LiveKit. Questions go through `/api/question`.
- Don't add a public chat without a moderation plan. Questions only for now.
