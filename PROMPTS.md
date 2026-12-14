# Phase prompts for T3 Code

Run one at a time, in a fresh thread each. Check the "done when" yourself before starting the next. Each prompt assumes the agent has read AGENTS.md.

---

## Phase 1: sign-up and registered pages, final copy and phone layout

```
Read AGENTS.md. Phase 1 only.
The sign-up page (src/pages/open-house/index.astro) and registered page (registered.astro) work but use placeholder copy and a plain layout.
1. Replace the copy with the copy I paste below (from Paper pages B and C). Keep [bracketed] items as visible placeholders, never invent a fact.
2. Make both pages launch-ready on a phone first (375px wide), then desktop, in the style in AGENTS.md.
3. Add the 45-second host video slot on the registered page (a <video> with a poster; leave src empty if I don't give one).
Don't touch src/lib or the API routes. Run npm run check and npm run build. Show me screenshots at 375px and 1280px.
[paste Paper B and C copy here]
```

Done when: a test sign-up on your phone looks finished, the calendar button adds the event, and the registered page shows the right day and time.

---

## Phase 1.5: port the demo screens (DONE Dec 14 in chat; kept for reference)

```
Read AGENTS.md, then open public/demo/index.html and click through every screen (it runs on fake data).
Rebuild the parent room (live/[id].astro) and the host console (host/[id].astro) to match the demo, wired to the real APIs and LiveKit:
1. Move the deck from public/demo/data.js into src/lib/deck.ts. The host's slide change goes out over LiveKit data (topic "slide") and is logged with the existing slide mark.
2. Add the moderator view: host/[id].astro?role=mod with its own key, the question queue sorted by count, duplicates grouped, AI draft in the answer box, "Answer for everyone", "Just to them", "Send to host", "Seen", "Hide".
3. Add question status, the host lane, spotlight, push panel, push next-step button, thumbs up, raise hand, invite to talk (mic only), remove and block.
4. Reuse public/demo/styles.css classes. Phone first.
Don't change src/lib/attendance.ts or the event names. Run npm run check and npm run build. Show me screenshots at 390px and 1440px of the parent room and the host studio, side by side with the demo.
```

Done when: you can run the same click-through as the demo with two real browsers, and every question, slide change and button click shows up in Neon.

---

## Phase 2: live room you'd show a parent

```
Read AGENTS.md. Phase 2 only.
The live room (src/pages/open-house/live/[id].astro) and host console (host/[id].astro) work. Make them launch-ready:
1. Waiting screen before Go live: the session title, the when line, "Keep this tab open", and the host's photo if set.
2. On a phone: the slides fill the width, the host camera sits in a small corner, the question box sits under the video, nothing scrolls sideways.
3. Reconnect: if the connection drops, show "Reconnecting" and rejoin on its own (livekit-client RoomEvent.Reconnecting / Reconnected).
4. Host console: show a live count of people in the room (room participants minus hosts) and the current slide number.
5. Keep the 15-second heartbeat exactly as it is.
Run npm run check and npm run build.
```

Done when: you host a 10-minute dry run, 5 people join on phones, and /admin/open-house shows each of them with the right state after the first pass (set the session's ended_at back 31 minutes and hit /api/cron/classify to test it without waiting).

---

## Phase 3: recording, replay and on-demand

```
Read AGENTS.md. Phase 3 only.
1. Recording: Go live already calls startRecording (src/lib/livekit.ts). Make it work with a Cloudflare R2 bucket using the REC_S3_* env vars; the LiveKit webhook (egress_ended) saves the file location. Make recording_url a public or signed URL the replay page can play.
2. Replay page (replay.astro): chapters as a clickable list under the video; one main button by state, read from the registration:
   missed and test not done -> "See where your athlete's math really is" (placement test), plus "Rather watch it live?" with the next session;
   test done -> "Book a shadow day";
   plus the Jelani card in the state that applies. Copy from Paper pages D and J, which I'll paste.
3. On-demand (watch.astro): 3-field form (first name, email, athlete's grade) that registers to the 'on-demand' session, then the player with chapters, sending mode 'on_demand' heartbeats every 15 s like the replay page.
Run npm test, npm run check, npm run build.
[paste Paper D, E and J copy here]
```

Done when: a dry run's recording plays on the replay page, a 60% replay view turns missed into replay_watched on the final pass, and an on-demand view shows in the scorecard.

---

## Phase 4: reporting

```
Read AGENTS.md. Phase 4 only.
/admin/open-house has the numbers. Add: a proper drop-off line chart (minute by minute, % of people who joined), a per-slide table with the biggest drop highlighted, the AI readout, and a CSV export of every registration with state, live minutes, replay %, questions asked and button clicks. No new tables.
```

Done when: you can read one session's drop-off by slide in under a minute.

---

## Phase 5: AI

```
Read AGENTS.md. Phase 5 only.
1. Call GET {TFY_BASE_URL}/models with my key and set AI_MODEL / AI_MODEL_FAST to ids that exist (prefer gemini-4-neon; a flash model for question triage if one is listed).
2. Replace FACTS in src/lib/ai.ts with the fact sheet I paste. Keep bracketed items bracketed; the prompt already refuses to state them.
3. Transcript: after the recording lands, send its audio to the gateway's audio/transcriptions route if a transcription model is listed; store the transcript and pass it to chaptersFor.
Never show AI-written words to parents without the moderator approving them.
```

Done when: in a dry run the moderator sends 3 drafted answers and the replay gets chapters on its own.
