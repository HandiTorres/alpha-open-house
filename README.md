> **Moved (Dec 15 2026).** This app now lives in [HandiTorres/alpha-sports-prototype](https://github.com/HandiTorres/alpha-sports-prototype) under `live/`, with this history. Vercel deploys from there. This repo is no longer connected to Vercel: changes pushed here do nothing.

# alpha-open-house

Our own webinar software for the Alpha Sports Academy Online open house: sign-up, live room, host console, replay, attendance tracking and the AI question helper. The build spec is `AGENTS.md`; phase-by-phase prompts for T3 Code are in `PROMPTS.md`.

**The UI is `public/demo/`**: one script that runs as a clickable demo on fake data (`/demo/`) and as the real room on the live pages below.

## What's live in this repo (Dec 14 2026)

The screens in `public/demo/` are now the real app. The same `app.js` runs in demo mode (fake data, `/demo/`) and in live mode on these pages:

| Page | Who | Link |
|---|---|---|
| Sign-up | parents | `/open-house` |
| Parent room | parents, from every email | `/open-house/live/<session>?t=<join token>` |
| Host studio | the host | `/open-house/host/<session>?k=<host key>` |
| Moderator | the moderator | `/open-house/host/<session>?k=<moderator key>` |
| Admin | team | `/admin/open-house?k=<ADMIN_KEY>` |

Live mode keeps all state in Neon (`src/lib/room.ts`, one endpoint `/api/room`), runs video on LiveKit, and sends one LiveKit data message ("sync") after every change so open pages refetch. Without LiveKit keys pages poll every 4 seconds, so everything but video works.

Tested Dec 14 on a local Postgres with five browsers (host, moderator, three parents, one on a phone): join with the name prefilled, waiting screen, Go live, slide changes, a live poll, questions with status, answer for everyone, send to host, spotlight, pushed button and panel, raise hand and invite to talk, remove, end, and the admin report from real rows. First-time setup from the admin page (Create the tables, create a session) tested on an empty database. Not tested here: LiveKit video and audio (needs the keys; check in the dry run).

## Two different "Neon"s

- **Gemini 4 Neon** is the AI model (`gemini-group/gemini-4-neon` on the Trilogy gateway). It drafts the moderator's answers, chapters and the team readout, and it's the default coding model in `opencode.json`. Set in Vercel as `AI_MODEL`.
- **Neon Postgres** is the database (Vercel Storage > Neon). Any Postgres works if you'd rather use another: set `DATABASE_URL`.

## Setup, in order (about 20 minutes)

1. **Repo.** Push this folder to GitHub (private) and connect it to the Vercel project `alpha-open-house` on the Strata team (already created, public, framework Astro).
2. **Neon.** Vercel project > Storage > Create > Neon. It adds `DATABASE_URL`.
3. **Env vars** in Vercel: `ADMIN_KEY` and `CRON_SECRET` (long random strings: `openssl rand -hex 24`), `SITE_URL` (the app's address), `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` (Palmer's LiveKit Cloud project or a new one at cloud.livekit.io), `TFY_API_KEY`. Optional: `CTA_SHADOW_URL`, `CTA_TEST_URL`, `CTA_CALL_URL` (where the pushed buttons go), `REC_S3_*` (recording), `RESEND_API_KEY`, `POSTHOG_KEY`. Redeploy.
4. **Admin.** Open `/admin/open-house?k=<ADMIN_KEY>`. The setup card shows what's connected. Press "Create the tables", then create the first session. The sessions table gives you the host and moderator links.
5. **LiveKit webhook** (optional backup for attendance): LiveKit > Settings > Webhooks > `https://<app>/api/livekit-webhook`.
6. **Dry run.** Host on a laptop, moderator on another, five phones as parents. Check video, sound, screen share and invite-to-talk.

## Ways to build

**A. T3 Code + OpenCode on GPT-6.3 Astra and Gemini 4 Neon (your main lane).** `opencode.json` in this repo points OpenCode at the Trilogy gateway with both models. Suggested split: GPT-6.3 Astra for the big UI port (turning `public/demo` into the real Astro pages, PROMPTS.md "UI" prompt), Gemini 4 Neon for the smaller phase work and fixes. Confirmed on your key Dec 14: `openai-primary/gpt-6.3-astra` and `codex-group/gpt-6.3-astra` (and `gemini-group/gemini-4-neon`). With `TFY_API_KEY` in your shell, open this folder in T3 Code, start an OpenCode thread and pick the model. Billing goes to your $2,000/day gateway budget, not your Ramp card. If OpenCode rejects the config (older OpenCode uses the v1 format), use this instead:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "model": "tfy/gemini-group/gemini-4-neon",
  "provider": {
    "tfy": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "Trilogy AI gateway",
      "options": { "baseURL": "https://tfy.promptlens.trilogy.com", "apiKey": "{env:TFY_API_KEY}" },
      "models": {
        "gemini-group/gemini-4-neon": { "name": "Gemini 4 Neon" },
        "openai-primary/gpt-6.3-astra": { "name": "GPT-6.3 Astra" }
      }
    }
  }
}
```

**B. T3 Code + Codex through the gateway.** Follow `_docs/truefoundry/codex-subscription-setup.md` in tsa-homepage (`model_provider = "tfy"`, `codex-group/gpt-5.6-sol`). It needs IT to have granted your key `codex-group`; if not, `openai-group/gpt-5.6-sol` works pay-as-you-go on the same budget. Good second opinion on hard bugs.

**C. Claude Code.** Your Claude Teams seat works as is. `CLAUDE.md` points it at `AGENTS.md`.

**D. Claude in chat.** Send the zip or the repo link back and I can keep building phases here and hand back a new zip or a branch.

Check what your key can call: `curl -s https://tfy.promptlens.trilogy.com/models -H "Authorization: Bearer $TFY_API_KEY" | grep -oE '"id":"[^"]*(gemini|astra)[^"]*"'`

## Costs to expect (estimates, check before launch)

- **LiveKit.** Assume 2 sessions a week, 45 minutes, about 50 parents each: 2 × 45 × 51 × 4.33 ≈ 19,900 participant minutes a month, against 5,000 on the free Build plan, so the Ship plan ($50 a month, 150,000 minutes). Recording is 2 × 45 × 4.33 ≈ 390 minutes a month, against 60 free and 600 on Ship. Bandwidth is the one to watch: at about 1.5 Mbps per parent, 50 parents × 45 minutes ≈ 25 GB a session, about 220 GB a month. That's close to Ship's included bandwidth, so check the current number on livekit.com/pricing. Reusing TSA's existing LiveKit project may avoid a new bill.
- **Neon.** The free tier covers this volume.
- **Gateway.** A few cents a session.
