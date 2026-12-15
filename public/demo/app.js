/* Alpha Live: the open house room UI. One file, no build step.
   Demo mode (public/demo/index.html): every tab shares one state through localStorage + BroadcastChannel,
   so the host studio in one tab drives the parent room in another. "Fill the room" simulates 38 parents.
   Live mode (window.ALPHA_LIVE set by the Astro pages): the same state comes from /api/room (Neon),
   every action is POSTed there, video runs on LiveKit, and a LiveKit "sync" message tells pages to refetch. */
(() => {
  const D = window.DEMO;
  const CFG = window.ALPHA_LIVE || null;
  const LIVE = !!CFG;
  const MEDIA = { cam: null, screen: null };
  // Folder this script was loaded from, so the logo works on /demo and on the live pages.
  const ASSET = (document.currentScript && document.currentScript.src.replace(/[^/]*$/, "")) || "/demo/";
  let skew = 0; // server clock minus ours, so every page shows the same timer
  const now = () => Date.now() + skew;
  const KEY = "alpha-live-demo-v2";
  const TAB = Math.random().toString(36).slice(2, 8);
  let bc = null; if (!LIVE) { try { bc = new BroadcastChannel("alpha-live-demo"); } catch {} }
  const ROUTES = { "": "Product", email: "Email", join: "Join", room: "Parent room", studio: "Host studio", mod: "Moderator", admin: "Admin" };

  // ---------- state ----------
  const fresh = () => ({
    status: "backstage", startsAt: Date.now() + 4 * 60e3, liveAt: null, endedAt: null,
    scene: 0, layout: "both", mic: true, cam: true, sharing: false, rec: true, locked: false, qPaused: false,
    viewers: [], questions: [], votes: {}, panelOpens: { cost: 0, screen: 0 }, pushed: null, cta: null, spotlight: null,
    thumbs: 0, chat: [{ from: "mod", text: "I'm on questions. I'll send you the most-asked ones as they come in.", at: Date.now() }],
    settings: { seen: true, thumbs: true, hands: true, answeredPublic: true, lockAfter: 15 }, sim: false, simOwner: null, seq: 1
  });
  const load = () => { if (LIVE) return null; try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } };
  let S = load() || (LIVE ? { ...fresh(), chat: [], loading: true } : fresh());
  const save = () => { if (LIVE) return; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} bc && bc.postMessage({ t: "state" }); };
  const act = (fn) => { S = load() || S; fn(S); save(); render(); };
  if (bc) bc.onmessage = (e) => { if (e.data.t === "state") { S = load() || S; render(); } if (e.data.t === "react") floatEmoji(e.data.e); };
  window.addEventListener("storage", (e) => { if (!LIVE && e.key === KEY) { S = load() || S; render(); } });

  // Per-tab things: who "I" am in the parent room, my answers to the try-it scenes, open panel.
  const ME_KEY = "alpha-live-me";
  const me = () => { if (LIVE) return S.joined ? S.me : null; try { return JSON.parse(sessionStorage.getItem(ME_KEY) || "null") || memMe; } catch { return memMe; } };
  let memMe = null;
  const setMe = (m) => { memMe = m; try { sessionStorage.setItem(ME_KEY, JSON.stringify(m)); } catch {} };
  const local = { tab: {}, panel: null, scene: {}, qFilter: "open", menu: null, adminTab: LIVE ? "sessions" : "report", toast: null, sideTab: "ask", endArm: 0, admin: { sessions: null, report: null, sid: null } };

  // ---------- helpers ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const tsec = (t) => { const [m, s] = t.split(":").map(Number); return m * 60 + s; };
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const hashRoute = () => (location.hash.replace(/^#\/?/, "").split("?")[0] || "");  // plain #room, #studio etc.
  // Live pages have one view per role; the hash only matters in the demo.
  const route = () => !LIVE ? hashRoute() : CFG.role === "viewer" ? (S.joined ? "room" : "join") : CFG.role === "host" ? "studio" : CFG.role === "mod" ? "mod" : "admin";
    const initials = (n) => n.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const toast = (t) => { local.toast = t; render(); clearTimeout(toast.t); toast.t = setTimeout(() => { local.toast = null; render(); }, 2600); };
  const elapsed = () => (S.liveAt ? (S.endedAt || now()) - S.liveAt : 0);
  const inRoom = () => S.viewers.filter((v) => !v.left && !v.removed);
  const scene = () => D.deck[S.scene] || D.deck[0];
  const hostName = () => (LIVE ? S.hostName || "Your host" : D.host.name);
  const hostInitials = () => (LIVE ? initials(hostName()) : D.host.initials);
  // Times read the same everywhere (sign-up page, emails, room): Central, like "Wednesday, Dec 16 at 6:30 pm Central".
  const ctTime = (ms) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }).toLowerCase().replace(":00", "");
  const startTime = () => (LIVE ? `${ctTime(S.startsAt)} Central` : "6:30 pm Central");
  const whenLine = (ms) => `${new Date(ms).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "America/Chicago" })} at ${ctTime(ms)} Central`;
  const groupCount = (q) => 1 + S.questions.filter((x) => x.dupOf === q.id).length;

  // ---------- demo bar ----------
  function demobar() {
    if (LIVE) { const bar = document.querySelector(".demobar"); if (bar) bar.style.display = "none"; return; }
    const r = route();
    const links = Object.entries(ROUTES).map(([k, v]) => `<a href="#${k || "product"}" class="${r === k || (!k && r === "product") ? "on" : ""}">${v}</a>`).join("");
    document.getElementById("demobar").innerHTML =
      `<span class="brand">Alpha Live · demo</span>${links}<span class="sp"></span>
       <button data-act="sim">${S.sim ? "■ Stop the simulated parents" : "▶ Fill the room with 38 parents"}</button>
       <button data-act="reset">Reset</button>`;
  }

  // ---------- product page (Taha's idea: market it first, so every view and job is named) ----------
  function product() {
    const role = (ico, name, link, jobs, feats) => `
      <div class="card role"><h3><span class="ico">${ico}</span>${name}</h3>
        <div class="jobs">${jobs.map((j) => `<span class="tag blue">${esc(j)}</span>`).join("")}</div>
        <ul>${feats.map((f) => `<li>${f}</li>`).join("")}</ul>
        <a class="btn sm ghost" href="${link}">Open this screen</a></div>`;
    return `<div class="wrap">
      <section class="hero">
        <div class="kicker">Alpha Live · working name</div>
        <h1>Our own open house room.<br/>Built to help a parent decide.</h1>
        <p class="lead">A parent taps the link in their email and they're in. No download, no account, no Zoom. Everything they need to understand the school happens inside the room, and every minute is measured, so we know which slide loses people and who's ready for a shadow day.</p>
        <div class="row wrap-it"><a class="btn" href="#join">See it as a parent</a><a class="btn ghost" href="#studio">See it as the host</a><a class="btn ghost" href="#mod">As the moderator</a><a class="btn ghost" href="#admin">As an admin</a></div>
        <p class="small muted" style="margin-top:12px">Try it: open the host studio in one tab and the parent room in another, press Go live, then "Fill the room" in the dark bar. The tabs stay in sync.</p>
      </section>
      <h2>How a parent moves through it</h2>
      <div class="flow">${[["Email", "Reminder with their personal link"], ["Join", "Name already filled in. One question."], ["Before it starts", "What they'll walk out with, the host, an ask box"], ["Live", "Slides, host camera, try-it moments, questions"], ["Next step", "Shadow day or placement test, pushed live"], ["Replay", "Chapters and the same next step"]].map((s, i) => `<div class="st"><span class="n">${i + 1}</span><b>${s[0]}</b><span>${s[1]}</span></div>`).join("")}</div>
      <h2 style="margin-top:34px">Four views, and the job each one does</h2>
      <div class="roles">
        ${role("👪", "Parent (viewer)", "#join", ["Get in without friction", "Understand the school for my kid", "Get my question answered", "Know the next step"], [
          "Join from the email link: name filled in, one optional question, no password", "Before it starts: what you'll walk out with, the host's face, an ask box (no countdown loop)", "Live: slides built into the room, the host on camera, try-it moments (build your day, the 90% rule, screen time)", "One question box. Questions carry the kid's grade and sport so the host never has to ask", "Status on your question: 👀 seen, 🎙️ coming up live, ✅ answered", "Two panels that open under the video without stopping it: What it costs, Screen time", "Thumbs up and raise hand, nothing more", "Phone first: big slide text, the video stays pinned while you scroll"])}
        ${role("🎙️", "Host", "#studio", ["Run the show without fumbling", "Know who's in the room", "Answer the right questions live"], [
          "Run of show with planned times and an on-time / behind clock", "Slides and interactive scenes live in the app: no Google Slides", "Mic, camera, screen share, layout (slides + camera, camera only, slides only)", "Speaker notes and what's next", "The host lane: only the questions the moderator sends, most-asked first", "Spotlight a question on screen, push a panel or a next-step button to everyone", "Room pulse: who's here, late joiners, athletes watching, poll results", "Recording on by default, lock the room, end for everyone"])}
        ${role("🧭", "Moderator", "#mod", ["Every question seen fast", "Simple ones answered in text", "Big ones sent to the host", "Keep the room safe"], [
          "One queue, most-asked first, duplicates grouped (+2 asked this)", "Each question shows the parent, kid, grade, sport and state", "A draft answer from the approved fact sheet, edited before it's sent", "Send to the host lane, answer in text (to everyone or just them), hide", "Late joiners list, hands raised", "People controls: bring on stage, mute, camera off, remove, block", "The two next steps one tap away: shadow day, placement test", "Backstage chat with the host"])}
        ${role("📊", "Admin", "#admin", ["Schedule and staff sessions", "See if it worked", "Follow up with the right families"], [
          "Weekly sessions with a host and moderator each, plus the on-demand cut", "The seven numbers after every session (below)", "Drop-off by minute and by slide", "Every attendee with their state: stayed to the end, left early, missed, watched the replay", "Leftover questions answered in the follow-up email", "Scenes, panels and buttons library; emails and texts; team roles; settings"])}
      </div>
      <h2 style="margin-top:34px">The seven numbers we read after every session</h2>
      <div class="cols3">${[["Show-up rate", "Joined live ÷ registered"], ["Watch time", "Average minutes, and how many were still there at the offer"], ["Questions per parent", "Under 0.3 means the room was passive"], ["Panel opens", "Cost and screen time, each counted"], ["Booked or started", "Shadow days booked + placement tests started, from this session"], ["Booked or started ÷ attendees", "Not ÷ registrations, or it looks worse than it is"], ["Cost per attendee", "Once anything paid fills the room"]].map((m) => `<div class="metric"><b>${m[0]}</b><span class="muted small">${m[1]}</span></div>`).join("")}
        <div class="metric"><b>Plus: drop-off by slide</b><span class="muted small">Which slide loses parents, so the deck gets better every week</span></div></div>
      <h2 style="margin-top:34px">Left out on purpose</h2>
      <div class="card"><ul style="margin:0;padding-left:18px">
        <li>A parent-to-parent chat. Questions only: a decision room, not a chat room, and other families never see your name.</li>
        <li>A full emoji bar. Thumbs up and raise hand only: a wall of emoji turns it into a chat room and tells the host nothing.</li>
        <li>An AI answer box during the live session. A tuition decision deserves a person. AI drafts the moderator's answers and the follow-up email instead.</li>
        <li>Parents on camera, breakout rooms, downloads, an app install, extra sign-up questions.</li>
      </ul></div>
      <p class="small muted" style="margin-top:22px">Built on LiveKit (video), Neon (data), Vercel (hosting), Resend (email), PostHog (analytics) and the Trilogy AI gateway (question drafts). Demo content is from the Open House v5 deck; [brackets] are facts still to confirm.</p>
    </div>`;
  }

  // ---------- email ----------
  function email() {
    return `<div class="wrap"><div class="mail">
      <div class="hd"><b>Alpha Sports Academy Online</b> &lt;admissions@alphasports.school&gt;<br/>To: dana@example.com · Subject: <b>Tonight at 6:30 pm Central: your open house link</b></div>
      <div class="bd"><div class="logo">ALPHA SPORTS ONLINE</div>
        <p>Hi Dana,</p>
        <p>Tonight we'll show you how Jordan's school day would actually work: 2x the learning in 2 focused hours, at Jordan's level, and the rest of the day for basketball.</p>
        <p>Your link is personal, so it takes you straight in. No download and no password.</p>
        <p style="margin:24px 0"><a class="btn" href="#join">Join the open house</a></p>
        <p class="small muted">Tonight, 6:30 pm Central · about 45 minutes · <a href="#join">Add to calendar</a><br/>Can't make it? <a href="#join">Watch it on demand</a> instead.</p>
        <hr class="sep"/><p class="tiny muted">You're getting this because you asked about Alpha Sports Academy Online. <a href="#">Unsubscribe</a></p>
      </div></div></div>`;
  }

  // ---------- join ----------
  function join() {
    if (LIVE && S.loading) return `<div class="join"><div class="card"><p class="muted">Opening your open house…</p></div></div>`;
    if (LIVE && S.error) return `<div class="join"><div class="card"><h2>${esc(S.error)}</h2><p class="muted">If you registered, use the link in your most recent open house email.</p></div></div>`;
    const m = (LIVE ? S.me : me()) || { name: "Dana Reyes", kid: "Jordan", grade: "8th", sport: "Basketball", state: "TX", withAthlete: null };
    local.join = local.join || { ...m };
    const j = local.join;
    // Layout follows Paper: "5 · The live room" > L1 Join.
    const starts = S.status === "live" ? `<span class="doors live"><i></i>Live now</span>` : S.status === "ended" ? `<span class="doors off"><i></i>Ended</span>` : `<span class="doors"><i></i>Doors are open · starts in <span data-clock="start">${mmss(S.startsAt - now())}</span></span>`;
    return `<div class="join"><div class="card">
      <div class="joinhead"><img class="alphalogo" src="${ASSET}alpha-logo.svg" alt="Alpha" /><span class="vr"></span><span class="brandline">SPORTS ONLINE</span></div>
      ${starts}
      <h1 class="welcome">Welcome back, ${esc(j.name.split(" ")[0])}.</h1>
      <p class="lede">${esc(LIVE ? whenLine(S.startsAt) : D.session.when)}. About ${D.session.length} minutes. Nothing to download.</p>
      <label class="f" for="jn">Your name, as the host will see it</label>
      <input id="jn" data-keep="jn" value="${esc(j.name)}" data-bind="join.name" />
      <label class="f">Is ${esc(j.kid)} watching with you?</label>
      <div class="seg pills"><button data-act="joinAthlete" data-v="yes" class="${j.withAthlete === true ? "on" : ""}">Yes, together</button><button data-act="joinAthlete" data-v="no" class="${j.withAthlete === false ? "on" : ""}">Just me tonight</button></div>
      <label class="f" for="jq">Anything you want us to cover? <span class="muted" style="font-weight:400">Optional</span></label>
      <textarea id="jq" data-keep="jq" rows="2" placeholder="e.g. how practice fits around school"></textarea>
      <button class="btn dark block big" style="margin-top:22px" data-act="doJoin">Join the open house</button>
      <button class="linkbtn" data-act="sound">🔊 Test my sound</button>
      <p class="tiny muted" style="text-align:center;margin-top:6px">Other families can't see your name. We already have ${esc(j.kid)}'s grade and sport, so the host can answer for ${esc(j.kid)}.</p>
    </div></div>`;
  }

  // ---------- stage (shared) ----------
  function stage(role) {
    const sc = scene();
    const waitingView = role === "viewer" && (S.status === "backstage" || S.status === "ended");
    const lay = (S.layout === "cam" && !waitingView ? "cam-only" : S.layout === "slides" ? "slides-only" : "") + (!waitingView && !S.sharing && /^(poll|try-)/.test(sc.kind) ? " has-scene" : "") + (!waitingView && !S.sharing && sc.img ? " has-img" : "");
    let inner = "";
    if (S.status === "backstage" && role === "viewer") {
      // Paper: "5 · The live room" > L2 Lobby. Videos loop in a layer that survives re-renders (see lobbySync).
      inner = lobbyItems().length ? `<div id="lobbyslot" class="lobbyslot"></div>`
        : `<div class="slide img"><img src="${ASSET}deck/00-p1-starting-soon.jpg" alt="Starting soon. You're in. We start at ${esc(startTime())}." /></div><div class="lobbychip low"><i></i>Lobby · starts in <span data-clock="start">${mmss(S.startsAt - now())}</span></div>`; // no lobby videos yet: the deck's own pre-roll slide
    } else if (S.status === "ended" && role === "viewer") {
      inner = `<div class="waiting"><div><h2>Thanks for coming.</h2><p style="color:#d6d6ec">Your replay and next step land in your inbox within the hour.</p></div></div>`;
    } else if (S.sharing || sc.kind === "demo") {
      inner = MEDIA.screen ? `<video id="screenvid" autoplay muted playsinline style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000"></video>`
        : `<div class="video-ph"><div style="text-align:center"><div class="play" style="margin:0 auto 10px">🖥️</div><div style="font-weight:700">${esc(hostName())} is sharing their screen</div><div style="color:#b8b8d8;font-size:13px">${esc(sc.kind === "demo" ? "Live demo: inside TimeBack" : "Screen share")}</div></div></div>`;
    } else inner = sceneHtml(sc, role);
    const spot = S.spotlight ? S.questions.find((q) => q.id === S.spotlight) : null;
    const guests = S.viewers.filter((v) => v.onStage && !v.removed);
    return `<div class="stage ${lay}${waitingView ? " is-waiting" : ""}" id="stage">${inner}
      ${spot ? `<div class="spot"><div class="who">${/^(8|11)/.test(spot.grade) ? "An" : "A"} ${esc(spot.grade)} grade ${esc(String(spot.sport).toLowerCase())} parent asks</div>${esc(spot.text)}</div>` : ""}
      ${guests.length ? `<div class="guests">${guests.map((g) => `<div class="guest">${initials(g.name)}<span class="nm">${esc(g.name)} ${g.muted ? "🔇" : "🎙️"}</span></div>`).join("")}</div>` : ""}
      <div class="cam">${MEDIA.cam && S.cam ? `<video id="hostcam" class="${role === "host" ? "mirror" : ""}" autoplay muted playsinline></video>` : S.cam ? `<div class="av">${hostInitials()}</div>` : `<div style="font-size:12px;color:#b8b8d8">Camera off</div>`}
        <span class="nm">${esc(hostName())}</span>${S.mic ? "" : `<span class="mic-off">muted</span>`}</div>
      <div class="floaters"></div>
      ${S.status === "live" && sc.kind === "slide" ? `<div class="num">${S.scene + 1} / ${D.deck.length}</div>` : ""}</div>`;
  }

  function sceneHtml(sc, role) {
    const st = local.scene;
    // Real slides from the Google Slides deck, exported as images (data.js deck[].img).
    if (sc.kind === "slide" && sc.img) return `<div class="slide img"><img src="${ASSET}deck/${esc(sc.img)}" alt="${esc(sc.h)}" decoding="async" /></div>`;
    if (sc.kind === "slide") {
      return `<div class="slide"><div class="sk">${esc(sc.k)}</div><h2>${esc(sc.h)}</h2>${sc.big ? `<div class="big">${esc(sc.big)}</div>` : ""}${sc.b ? `<div class="body">${esc(sc.b)}</div>` : ""}
        ${sc.pts ? `<div class="pts">${sc.pts.map((p) => `<div><b>${esc(p[0])}</b>${esc(p[1])}</div>`).join("")}</div>` : ""}</div>`;
    }
    if (sc.kind === "clip") return `<div class="video-ph"><div style="text-align:center"><div class="play" style="margin:0 auto 10px">▶</div><div style="font-weight:700">${esc(sc.h)}</div><div style="color:#b8b8d8;font-size:13px">${esc(sc.b)}</div></div></div>`;
    if (sc.kind === "poll") {
      const counts = sc.options.map((_, i) => Object.values(S.votes).filter((v) => v === i).length);
      const total = counts.reduce((a, b) => a + b, 0);
      const mine = S.votes[me()?.id];
      return `<div class="scene"><span class="tryit">📊 Quick question · tap one</span><h2>${esc(sc.h)}</h2><div class="pollbars">
        ${sc.options.map((o, i) => { const pct = total ? Math.round((counts[i] / total) * 100) : 0; return `<button class="pollbar ${mine === i ? "mine" : ""}" ${role === "viewer" ? `data-act="vote" data-i="${i}"` : ""}><i style="width:${mine !== undefined || role !== "viewer" ? pct : 0}%"></i><span><b>${esc(o)}</b>${mine !== undefined || role !== "viewer" ? `<em>${pct}%</em>` : ""}</span></button>`; }).join("")}
        </div><div style="margin-top:auto;color:#9ea0ff;font-size:clamp(10px,1vw,13px)">${total} answered</div></div>`;
    }
    if (sc.kind === "try-mastery") {
      const a = st.mastery;
      const opts = [["3/4", false], ["6/8", false], ["7/10", true], ["9/12", false]];
      return `<div class="scene"><span class="tryit">👆 Try it ${role === "viewer" ? "yourself" : "(parents tap on their screen)"}</span><h2>${esc(sc.h)}</h2>
        <div class="panel" style="font-size:clamp(11px,1.3vw,16px)">A 6th grade check: which fraction is the largest?<div class="opts">${opts.map((o, i) => `<button class="opt ${a === i ? (o[1] ? "right" : "wrong") : ""}" ${role === "viewer" ? `data-act="mastery" data-i="${i}"` : ""}>${o[0]}</button>`).join("")}</div></div>
        <div style="margin-top:auto;color:#d6d6ec;font-size:clamp(10px,1.15vw,15px)">${a === undefined ? esc(sc.b) : opts[a][1] ? "Right. In TimeBack, 9 of 10 right moves your athlete up a level. Fewer, and it fills the gap first." : "Not quite, and that's the point: TimeBack would teach this gap before moving on."}</div></div>`;
    }
    if (sc.kind === "try-week") {
      const w = st.week || { school: "morning", practice: 15 };
      const block = { morning: [8, 9], midday: [11, 12], evening: [17, 18] }[w.school];
      const cells = Array.from({ length: 12 }, (_, i) => { const h = 7 + i; return h >= block[0] && h <= block[1] ? `<div class="school">School</div>` : h >= w.practice && h < w.practice + 2 ? `<div class="train">Practice</div>` : `<div class="rest">${h === 19 ? "Family" : "Free"}</div>`; }).join("");
      return `<div class="scene"><span class="tryit">👆 Build ${role === "viewer" ? "your athlete's" : "an athlete's"} day</span><h2>${esc(sc.h)}</h2>
        <div class="row wrap-it" style="gap:2%"><div style="flex:1;min-width:140px"><div style="font-size:clamp(9px,1vw,12px);color:#b8b8d8;margin-bottom:4px">School block (2x in 2 hours, with a live guide call)</div><div class="seg" style="grid-template-columns:repeat(3,1fr)">${["morning", "midday", "evening"].map((k) => `<button class="${w.school === k ? "on" : ""}" ${role === "viewer" ? `data-act="week" data-k="school" data-v="${k}"` : ""}>${k[0].toUpperCase() + k.slice(1)}</button>`).join("")}</div></div>
        <div style="flex:1;min-width:140px"><div style="font-size:clamp(9px,1vw,12px);color:#b8b8d8;margin-bottom:4px">Practice starts</div><div class="seg" style="grid-template-columns:repeat(3,1fr)">${[13, 15, 17].map((h) => `<button class="${w.practice === h ? "on" : ""}" ${role === "viewer" ? `data-act="week" data-k="practice" data-v="${h}"` : ""}>${h - 12} pm</button>`).join("")}</div></div></div>
        <div class="dayline">${cells}</div><div class="hours">${Array.from({ length: 12 }, (_, i) => `<span>${((7 + i - 1) % 12) + 1}${7 + i < 12 ? "a" : "p"}</span>`).join("")}</div>
        <div style="margin-top:auto;color:#d6d6ec;font-size:clamp(10px,1.1vw,14px)">An example, not a real student: a ninth grader who wrestles, about 15 hours a week in season.</div></div>`;
    }
    if (sc.kind === "try-screen") {
      const xp = st.xp ?? 40;
      const open = xp >= 120;
      return `<div class="scene"><span class="tryit">👆 Try it</span><h2>${esc(sc.h)}</h2>
        <div class="panel"><div class="row between" style="font-size:clamp(10px,1.1vw,14px);margin-bottom:6px"><span>Today's goal: 120 XP (2x in 2 hours)</span><b>${xp} XP</b></div><div class="xpbar"><i style="width:${Math.min(100, (xp / 120) * 100)}%"></i></div>
        <div class="devices">${[["📱", "Phone"], ["🎮", "Xbox"], ["📺", "TV"], ["💻", "Games on laptop"]].map((d) => `<div class="device ${open ? "open" : ""}"><span class="ic">${d[0]}</span>${d[1]}<br/><b>${open ? "Unlocked" : "Locked"}</b></div>`).join("")}</div></div>
        <div class="row" style="margin-top:auto;gap:10px">${role === "viewer" ? `<button class="btn sm" data-act="xp">${open ? "Reset" : "Finish a lesson (+40 XP)"}</button>` : ""}<span style="color:#d6d6ec;font-size:clamp(10px,1.1vw,14px)">${open ? "Goal hit: the screens open. Mastery adds more time." : esc(sc.b)}</span></div></div>`;
    }
    return "";
  }

  // ---------- parent room ----------
  function room() {
    const m = me();
    if (!m) return `<div class="wrap" style="text-align:center"><h2>Your link takes you in</h2><p class="muted">In the real room this page opens from the email. For the demo:</p><a class="btn" href="#join">Join as Dana (a demo parent)</a></div>`;
    const v = S.viewers.find((x) => x.id === m.id);
    if (v?.removed) return `<div class="wrap ended"><h2>You were removed from this session.</h2><p class="muted">If that was a mistake, reply to your open house email and we'll sort it out.</p></div>`;
    if (S.locked && !v) return `<div class="wrap ended"><h2>This session has started and the room is full.</h2><p class="muted">You can watch the replay tonight, or join the next live session.</p></div>`;
    if (S.pushed && S.pushed.at !== local.pushSeen) { local.pushSeen = S.pushed.at; local.panel = S.pushed.k; }
    const sc = scene();
    const live = S.status === "live";
    const idx = S.scene;
    const next = D.deck.slice(idx + 1).find((d) => d.sec !== sc.sec);
    const secs = [...new Set(D.deck.map((d) => d.sec))];
    const curSec = secs.indexOf(sc.sec);
    const top = `<div class="topline"><span class="ttl">${esc(LIVE ? S.title || D.session.title : D.session.title)}</span>
      ${live ? `<span class="tag red"><span class="live-dot"></span> LIVE <span data-clock="live">${mmss(elapsed())}</span></span>` : S.status === "ended" ? `<span class="tag">Ended</span>` : `<span class="tag blue">Starts at ${esc(startTime())}</span>`}
      ${S.rec && live ? `<span class="tag">● Recorded</span>` : ""}</div>`;
    const me2 = v || {};
    const onStageInvite = me2.invited && !me2.onStage;
    const panel = local.panel ? D.panels[local.panel] : null;
    const below = `${LIVE && local.needSound ? `<button class="btn block" style="margin-top:12px" data-act="sound">🔊 Tap for sound</button>` : ""}${LIVE && local.reconnecting ? `<div class="tag amber" style="margin-top:12px">Reconnecting…</div>` : ""}
      ${live || S.status === "backstage" ? `<div class="upnext">${live ? `<div style="min-width:0"><div class="tiny muted">Now</div><b>${esc(sc.sec)}</b></div><div class="agenda-mini">${secs.map((s, i) => `<i class="${i < curSec ? "done" : i === curSec ? "now" : ""}" title="${esc(s)}"></i>`).join("")}</div>${next ? `<div style="text-align:right;min-width:0"><div class="tiny muted">Up next</div><b>${esc(next.sec)}</b></div>` : ""}` : `<div><div class="tiny muted">Tonight</div><b>${secs.slice(0, 5).join(" · ")}…</b></div>`}</div>` : ""}
      ${S.cta && live ? `<div class="cta-banner"><div class="grow"><b>${esc(S.cta.label)}</b><div class="small" style="opacity:.85">${esc(S.cta.sub)}</div></div><button class="btn sm" data-act="ctaClick">${S.cta.key === "test" ? "Start" : "Book"}</button></div>` : ""}
      ${onStageInvite ? `<div class="cta-banner" style="background:var(--ink)"><div class="grow"><b>The host invited you to talk.</b><div class="small" style="opacity:.85">Your mic turns on. Your camera stays off unless you turn it on.</div></div><button class="btn sm" data-act="acceptStage">Join with mic</button><button class="btn sm light" data-act="declineStage">Not now</button></div>` : ""}
      <div class="row between wrap-it" style="margin-top:12px;gap:10px">
        <div class="reacts">${S.settings.thumbs && live ? `<button data-act="thumb" title="Thumbs up">👍</button>` : ""}${S.settings.hands && live ? `<button data-act="hand" title="${me2.handRaised ? "Lower hand" : "Raise hand to ask out loud"}" style="${me2.handRaised ? "background:var(--accent-soft);border-color:var(--accent)" : ""}">✋</button>` : ""}${me2.onStage ? `<button data-act="leaveStage" title="Leave the stage" style="width:auto;padding:0 12px;border-radius:99px;font-size:13px">Leave stage</button>` : ""}</div>
        <div class="row" style="gap:8px">${Object.entries(D.panels).map(([k, p]) => `<button class="chip ${local.panel === k ? "on" : ""}" data-act="panel" data-k="${k}">${p.icon} ${esc(p.title)}</button>`).join("")}</div>
      </div>
      ${panel ? `<div class="card" style="margin-top:12px"><div class="row between"><h3 style="margin:0">${panel.icon} ${esc(panel.title)}</h3><button class="btn sm light" data-act="panel" data-k="${local.panel}">Close</button></div>${panel.lines.filter((l) => !/^\s*\[/.test(l)).map((l) => `<p style="margin:8px 0 0">${esc(l)}</p>`).join("")}${panel.cta ? `<button class="btn sm" style="margin-top:12px" data-act="ctaClick" data-k="call">${esc(panel.cta)}</button>` : ""}<p class="tiny muted" style="margin-top:10px">The session keeps playing above.</p></div>` : ""}`;
    const mine = S.questions.filter((q) => q.by === m.id);
    const pub = S.settings.answeredPublic ? S.questions.filter((q) => q.public && q.answer && q.by !== m.id) : [];
    const statusOf = (q) => {
      if (q.status === "answered_live") return `<span class="status" style="color:var(--ok)">✅ Answered live${q.answeredAt ? ` at ${mmss(q.answeredAt - (S.liveAt || q.answeredAt))}` : ""}</span>`;
      if (q.status === "answered_text") return `<span class="status" style="color:var(--ok)">💬 Answered by the team</span>`;
      if (q.status === "live_queue") return `<span class="status" style="color:var(--warn)">🎙️ Coming up live</span>`;
      if (q.status === "seen" && S.settings.seen) return `<span class="status" style="color:var(--accent)">👀 Seen by the team</span>`;
      if (q.status === "hidden") return `<span class="status muted">Sent</span>`;
      return `<span class="status muted">✓ Sent</span>`;
    };
    const ask = `<div class="body">
        ${mine.length ? `<h4>Your questions</h4>${mine.map((q) => `<div class="q"><div class="txt">${esc(q.text)}</div>${statusOf(q)}${q.answer ? `<div class="ans">${esc(q.answer)}</div>` : ""}</div>`).join("")}` : `<div class="muted small" style="padding:6px 2px 12px">Ask anything about the school, the day or next steps. We answer the most-asked first, live.</div>`}
        ${pub.length ? `<h4 style="margin-top:16px">Answered for everyone</h4>${pub.map((q) => `<div class="q"><div class="meta">${/^(8|11)/.test(q.grade) ? "An" : "A"} ${esc(q.grade)} grade ${esc(q.sport.toLowerCase())} parent asked</div><div class="txt">${esc(q.text)}</div><div class="ans">${esc(q.answer)}</div></div>`).join("")}` : ""}
      </div>
      <div class="foot">${S.qPaused ? `<div class="small muted">Questions are paused for a moment.</div>` : `<textarea id="askbox" data-keep="askbox" rows="2" placeholder="Type your question" ${S.status === "ended" ? "disabled" : ""}></textarea>
        <div class="row between" style="margin-top:8px"><span class="tiny muted">Sent with ${esc(m.kid)}'s grade and sport</span><button class="btn sm" data-act="ask">Send</button></div>`}</div>`;
    const agenda = `<div class="body">${secs.map((s, i) => { const first = D.deck.find((d) => d.sec === s); return `<div class="row" style="padding:10px 4px;border-bottom:1px solid #f0f0f5;${i === curSec && live ? "font-weight:700;color:var(--accent)" : i < curSec && live ? "color:var(--muted)" : ""}"><span style="width:52px" class="small">${first.t}</span><span class="grow">${esc(s)}</span>${i === curSec && live ? `<span class="tag blue">Now</span>` : ""}</div>`; }).join("")}<p class="tiny muted" style="margin-top:12px">Missed something? The replay has chapters for each part.</p></div>`;
    const tab = local.sideTab;
    return `<div class="room"><div><div class="stagewrap">${top}${stage("viewer")}</div><div class="belowstage">${below}</div></div>
      <aside class="side"><div class="tabs"><button class="${tab === "ask" ? "on" : ""}" data-act="sideTab" data-k="ask">Ask${mine.some((q) => q.answer && !q.readAt) ? `<span class="count">new</span>` : ""}</button><button class="${tab === "agenda" ? "on" : ""}" data-act="sideTab" data-k="agenda">What's in tonight</button></div>${tab === "ask" ? ask : agenda}</aside></div>`;
  }

  // ---------- host studio + moderator ----------
  function sbar(role) {
    const sc = scene();
    const drift = S.status === "live" ? Math.round(elapsed() / 1000 - tsec(sc.t)) : 0;
    const driftTag = S.status !== "live" ? "" : drift > 90 ? `<span class="tag amber">${mmss(drift * 1000)} behind</span>` : drift < -90 ? `<span class="tag blue">${mmss(-drift * 1000)} ahead</span>` : `<span class="tag green">On time</span>`;
    return `<div class="sbar"><span class="ttl">${esc(LIVE ? S.title || D.session.title : D.session.title)}</span>
      ${S.status === "live" ? `<span class="tag red"><span class="live-dot"></span> LIVE <span class="timer" data-clock="live">${mmss(elapsed())}</span></span>` : S.status === "ended" ? `<span class="tag">Ended · ${mmss(elapsed())}</span>` : `<span class="tag">Backstage · parents see the welcome screen · starts in <span data-clock="start">${mmss(S.startsAt - now())}</span></span>`}
      ${driftTag}<span class="tag">👪 ${inRoom().length} in the room</span>
      <button class="tag ${S.rec ? "red" : ""}" style="border:0;cursor:pointer" data-act="toggle" data-k="rec">${S.rec ? "● Recording" : "○ Not recording"}</button>
      <button class="tag ${S.locked ? "amber" : ""}" style="border:0;cursor:pointer" data-act="toggle" data-k="locked">${S.locked ? "🔒 Room locked" : "🔓 Room open"}</button>
      <span class="grow"></span>
      ${!LIVE ? `<a class="btn sm light" href="#${role === "host" ? "mod" : "studio"}">Switch to ${role === "host" ? "moderator" : "host"} view</a>` : role === "host" && S.links?.mod ? `<button class="btn sm light" data-act="copyMod">Copy moderator link</button>` : ""}
      ${LIVE && local.reconnecting ? `<span class="tag amber">Reconnecting…</span>` : ""}
      ${S.status === "backstage" ? `<button class="btn sm" data-act="goLive">Go live</button>` : S.status === "live" ? `<button class="btn sm danger" data-act="end">${Date.now() - local.endArm < 3000 ? "Click again to end for everyone" : "End session"}</button>` : LIVE ? `<span class="tag">Replay and follow-ups go out from here</span>` : `<button class="btn sm ghost" data-act="reset">Start a new demo session</button>`}</div>`;
  }

  function ros() {
    let last = "";
    return `<div class="ros"><div class="hd"><b>Run of show</b><div class="tiny muted">Click to jump · ← → keys</div></div><div class="list">${D.deck.map((d, i) => {
      const head = d.sec !== last ? `<div class="sec">${esc(d.sec)}</div>` : ""; last = d.sec;
      const ico = { slide: "▭", poll: "📊", "try-mastery": "👆", "try-week": "👆", "try-screen": "👆", demo: "🖥️", clip: "▶" }[d.kind];
      return `${head}<button class="it ${i === S.scene ? "on" : ""}" data-act="go" data-i="${i}"><span>${ico}</span><span>${esc(d.optional ? d.h : d.k || d.h)}${d.optional ? ' <span class="tiny muted">optional</span>' : ""}</span><span class="n">${d.t}</span></button>`;
    }).join("")}</div></div>`;
  }

  function pulse() {
    const r = inRoom();
    const late = r.filter((v) => v.late).length;
    const athletes = r.filter((v) => v.withAthlete).length;
    const sc = scene();
    let poll = "";
    if (sc.kind === "poll") {
      const counts = sc.options.map((_, i) => Object.values(S.votes).filter((v) => v === i).length); const tot = counts.reduce((a, b) => a + b, 0) || 1;
      poll = `<div class="card" style="margin-top:12px;padding:14px"><b>Poll: ${esc(sc.h)}</b>${sc.options.map((o, i) => `<div style="margin-top:8px"><div class="row between small"><span>${esc(o)}</span><b>${Math.round((counts[i] / tot) * 100)}%</b></div><div class="bar"><i style="width:${(counts[i] / tot) * 100}%"></i></div></div>`).join("")}</div>`;
    }
    const waiting = S.questions.filter((q) => q.status === "live_queue").length;
    return `<div class="pulse"><div class="metric"><span class="tiny muted">In the room</span><b>${r.length}</b><span class="tiny muted">${late} joined late</span></div>
      <div class="metric"><span class="tiny muted">Athletes watching</span><b>${athletes}</b><span class="tiny muted">say hi to them</span></div>
      <div class="metric"><span class="tiny muted">For you to answer live</span><b>${waiting}</b><span class="tiny muted">👍 ${S.thumbs} · ✋ ${r.filter((v) => v.handRaised).length}</span></div></div>${poll}`;
  }

  function pushRow() {
    return `<div class="row wrap-it" style="gap:6px;margin-top:10px"><span class="small muted" style="margin-right:4px">Push to everyone:</span>
      ${Object.entries(D.ctas).map(([k, c]) => `<button class="btn sm ${S.cta?.key === k ? "" : "light"}" data-act="pushCta" data-k="${k}">${S.cta?.key === k ? "✓ " : ""}${esc(c.label)}</button>`).join("")}
      ${Object.entries(D.panels).map(([k, p]) => `<button class="btn sm light" data-act="pushPanel" data-k="${k}">${p.icon} ${esc(p.title)} panel</button>`).join("")}
      ${S.cta ? `<button class="btn sm ghost" data-act="pushCta" data-k="">Take the button down</button>` : ""}</div>`;
  }

  function qCard(q, role) {
    const n = groupCount(q);
    const v = S.viewers.find((x) => x.id === q.by);
    const ago = Math.max(0, Math.round((now() - q.at) / 60000));
    const acts = role === "host"
      ? `<button class="btn sm" data-act="spot" data-id="${q.id}">${S.spotlight === q.id ? "Take off screen" : "Show on screen"}</button><button class="btn sm light" data-act="answeredLive" data-id="${q.id}">Answered live</button><button class="btn sm light" data-act="moveQ" data-id="${q.id}" data-d="-1">▲</button><button class="btn sm light" data-act="moveQ" data-id="${q.id}" data-d="1">▼</button>`
      : `<button class="btn sm" data-act="sendText" data-id="${q.id}" data-pub="1">Answer for everyone</button><button class="btn sm light" data-act="sendText" data-id="${q.id}" data-pub="0">Just to them</button><button class="btn sm light" data-act="toHost" data-id="${q.id}">🎙️ Send to host</button>${q.status === "new" ? `<button class="btn sm light" data-act="seen" data-id="${q.id}">👀 Seen</button>` : ""}<button class="btn sm light" data-act="hide" data-id="${q.id}">Hide</button>`;
    return `<div class="qm ${q.status}"><div class="who"><b style="color:var(--ink)">${esc(q.name)}</b><span>· ${esc(q.kid)}, ${esc(q.grade)} grade · ${esc(q.sport)} · ${esc(q.state)}</span>${v?.withAthlete ? `<span title="Athlete watching">🧒</span>` : ""}<span class="grow"></span><span>${ago ? `${ago}m ago` : "now"}</span></div>
      <div style="margin:6px 0;font-weight:500">${esc(q.text)}</div>
      <div class="row wrap-it" style="gap:6px"><span class="tag">${esc(q.topic)}</span>${n > 1 ? `<span class="tag blue">+${n - 1} asked this</span>` : ""}${q.status === "seen" ? `<span class="tag">👀 seen</span>` : ""}${q.status === "live_queue" ? `<span class="tag amber">🎙️ host lane</span>` : ""}${q.answer ? `<span class="tag green">answered</span>` : ""}</div>
      ${role === "mod" && !q.answer && q.status !== "hidden" ? `<div class="draft"><textarea id="d_${q.id}" data-keep="d_${q.id}" data-seen="${q.id}" placeholder="${q.draft ? "" : "No approved answer for this one. Write one, or send it to the host."}">${esc(q.draft || "")}</textarea>${q.draft ? `<div class="tiny muted" style="margin-top:4px">Draft from the approved fact sheet. Check it before you send.</div>` : ""}</div>` : ""}
      ${q.answer ? `<div class="ans" style="margin-top:8px;padding:8px 10px;background:#f4f4fb;border-radius:10px;font-size:13.5px">${esc(q.answer)}</div>` : ""}
      ${q.status !== "hidden" && !(q.answer && role === "mod") ? `<div class="acts">${acts}</div>` : ""}</div>`;
  }

  function peopleTab() {
    const r = S.viewers.filter((v) => !v.removed);
    const hands = r.filter((v) => v.handRaised && !v.left);
    const row = (v) => `<div class="person"><div class="av">${initials(v.name)}</div><div style="min-width:0"><div><b>${esc(v.name)}</b>${v.onStage ? ` <span class="tag blue">on stage</span>` : ""}${v.late ? ` <span class="tag amber">late</span>` : ""}${v.left ? ` <span class="tag">left</span>` : ""}</div><div class="tiny muted">${esc(v.kid)} · ${esc(v.grade)} grade · ${esc(v.sport)} · ${esc(v.state)} ${v.withAthlete ? "· 🧒 watching" : ""} ${v.device === "phone" ? "· 📱" : "· 💻"}</div></div>
      <div class="menu"><button data-act="menu" data-id="${v.id}">•••</button>${local.menu === v.id ? `<div class="pop">${v.onStage ? `<button data-act="pctl" data-k="mute" data-id="${v.id}">${v.muted ? "Ask to unmute" : "Mute"}</button><button data-act="pctl" data-k="camoff" data-id="${v.id}">Turn camera off</button><button data-act="pctl" data-k="unstage" data-id="${v.id}">Move back to the audience</button>` : `<button data-act="pctl" data-k="invite" data-id="${v.id}">Invite to talk (bring on stage)</button>`}${v.handRaised ? `<button data-act="pctl" data-k="lower" data-id="${v.id}">Lower hand</button>` : ""}<button data-act="pctl" data-k="remove" data-id="${v.id}" class="red">Remove from session</button><button data-act="pctl" data-k="block" data-id="${v.id}" class="red">Block (can't rejoin)</button></div>` : ""}</div></div>`;
    return `<div><div class="person"><div class="av" style="background:var(--ink);color:#fff">${hostInitials()}</div><div><b>${esc(hostName())}</b> <span class="tag">host</span><div class="tiny muted">${S.mic ? "🎙️ on" : "🔇 muted"} · ${S.cam ? "📷 on" : "camera off"}</div></div><span></span></div>
      <div class="person"><div class="av" style="background:var(--ink);color:#fff">AT</div><div><b>${esc(LIVE ? "Moderator" : D.moderator.name)}</b> <span class="tag">moderator</span><div class="tiny muted">questions</div></div><span></span></div>
      ${hands.length ? `<h4 style="margin:14px 0 4px">✋ Hands raised (${hands.length})</h4>${hands.map(row).join("")}` : ""}
      <h4 style="margin:14px 0 4px">In the room (${inRoom().length})</h4>${r.length ? r.filter((v) => !v.handRaised).map(row).join("") : `<p class="muted small">Nobody yet. Use "Fill the room" in the dark bar to simulate parents.</p>`}</div>`;
  }

  function chatTab(role) {
    return `<div class="chat">${S.chat.map((c) => `<div class="m ${c.from === role ? "me" : ""}"><div class="tiny" style="opacity:.7">${c.from === "host" ? "Host" : "Moderator"}</div>${esc(c.text)}</div>`).join("")}</div>
      <div class="row" style="margin-top:12px"><input id="chatbox" data-keep="chatbox" placeholder="Backstage only. Parents can't see this." /><button class="btn sm" data-act="chat" data-role="${role}">Send</button></div>`;
  }

  function studio(role) {
    const sc = scene();
    const tab = local.tab[role] || (role === "host" ? "lane" : "queue");
    const lane = S.questions.filter((q) => q.status === "live_queue").sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const filters = [["open", "To answer"], ["live_queue", "Host lane"], ["answered", "Answered"], ["hidden", "Hidden"]];
    const inF = (q, k) => (k === "answered" ? q.answer || q.status === "answered_live" : k === "open" ? (q.status === "new" || q.status === "seen") && !q.answer : q.status === k && !q.answer);
    const f = local.qFilter;
    const list = S.questions.filter((q) => !q.dupOf).filter((q) => inF(q, f))
      .sort((a, b) => groupCount(b) - groupCount(a) || a.at - b.at);
    const countBy = (k) => S.questions.filter((q) => !q.dupOf && inF(q, k)).length;
    const tabs = role === "host" ? [["lane", `For you to answer (${lane.length})`], ["people", "People"], ["chat", "Backstage"]] : [["queue", "Questions"], ["people", "People"], ["chat", "Backstage"]];
    let body = "";
    if (tab === "lane") body = lane.length ? lane.map((q) => qCard(q, "host")).join("") : `<p class="muted small">The moderator sends questions here, most-asked first. Answer them out loud, then mark them answered.</p>`;
    if (tab === "queue") body = `<div class="row between" style="margin-bottom:8px"><span class="small muted">Most-asked first. Duplicates are grouped.</span>${countBy("new") ? `<button class="btn sm light" data-act="seenAll">👀 Mark all new as seen</button>` : ""}</div>
      <div class="qa-filters">${filters.map(([k, l]) => `<button class="${f === k ? "on" : ""}" data-act="qFilter" data-k="${k}">${l} ${countBy(k)}</button>`).join("")}</div>
      ${list.length ? list.map((q) => qCard(q, "mod")).join("") : `<p class="muted small">Nothing here.</p>`}`;
    if (tab === "people") body = peopleTab();
    if (tab === "chat") body = chatTab(role);
    const lateList = inRoom().filter((v) => v.late);
    const center = role === "host"
      ? `<div class="tiny muted" style="margin-bottom:6px">WHAT PARENTS SEE${S.status === "backstage" ? " · the lobby until you go live" : ""}</div>${stage("host")}
        <div class="ctrls">
          <button class="cbtn ${S.mic ? "" : "off"}" data-act="toggle" data-k="mic"><span class="i">${S.mic ? "🎙️" : "🔇"}</span>${S.mic ? "Mute" : "Unmute"}</button>
          <button class="cbtn ${S.cam ? "" : "off"}" data-act="toggle" data-k="cam"><span class="i">📷</span>${S.cam ? "Stop video" : "Start video"}</button>
          ${LIVE ? "" : `<button class="cbtn ${MEDIA.cam ? "on" : ""}" data-act="realcam"><span class="i">🎥</span>${MEDIA.cam ? "Camera preview on" : "My camera"}</button>`}
          <button class="cbtn ${S.sharing ? "on" : ""}" data-act="share"><span class="i">🖥️</span>${S.sharing ? "Stop sharing" : "Share screen"}</button>
          <button class="cbtn" data-act="layout"><span class="i">▣</span>${{ both: "Slides + camera", cam: "Camera only", slides: "Slides only" }[S.layout]}</button>
          <button class="cbtn" data-act="go" data-i="${Math.max(0, S.scene - 1)}"><span class="i">◀</span>Back</button>
          <button class="cbtn on" data-act="go" data-i="${Math.min(D.deck.length - 1, S.scene + 1)}"><span class="i">▶</span>Next</button>
          <button class="cbtn ${S.qPaused ? "off" : ""}" data-act="toggle" data-k="qPaused"><span class="i">⏸</span>${S.qPaused ? "Q&A paused" : "Pause Q&A"}</button>
        </div>
        <div class="notes"><b>Notes · ${esc(sc.k || sc.h)}</b> <span class="tiny muted">(planned ${sc.t})</span><div style="margin-top:4px">${esc(sc.notes)}</div>${D.deck[S.scene + 1] ? `<div class="tiny muted" style="margin-top:8px">Next: ${esc([D.deck[S.scene + 1].k, D.deck[S.scene + 1].h].filter(Boolean).join(" · "))}</div>` : ""}</div>
        ${pushRow()}${pulse()}`
      : `<div class="tiny muted" style="margin-bottom:6px">WHAT PARENTS SEE · ${esc(sc.k || sc.h)}</div>${stage("mod")}${pushRow()}${pulse()}
        <div class="card" style="margin-top:12px;padding:14px"><b>Joined late (${lateList.length})</b><div class="small muted" style="margin:4px 0 8px">They missed the start. The replay link goes to them automatically; a quick "welcome, we're on ${esc(sc.sec.toLowerCase())}" in text helps.</div>${lateList.slice(0, 8).map((v) => `<span class="tag" style="margin:2px">${esc(v.name)} · ${esc(v.grade)}</span>`).join("") || `<span class="small muted">None yet.</span>`}</div>`;
    return `${sbar(role)}<div class="studio ${role === "mod" ? "mod" : ""}">${ros()}<section>${center}</section>
      <aside class="side" style="top:96px;height:calc(100vh - 110px)"><div class="tabs">${tabs.map(([k, l]) => `<button class="${tab === k ? "on" : ""}" data-act="stab" data-role="${role}" data-k="${k}">${l}</button>`).join("")}</div><div class="body">${body}</div></aside></div>`;
  }

  // ---------- admin ----------
  function admin() {
    const t = local.adminTab;
    const nav = [["sessions", "🗓️ Sessions"], ["report", "📊 Session report"], ["people", "👪 Families"], ["questions", "💬 Questions"], ["content", "🧩 Slides and scenes"], ["messages", "✉️ Emails and texts"], ["settings", "⚙️ Settings"]];
    return `<div class="admin"><nav>${nav.map(([k, l]) => `<button class="${t === k ? "on" : ""}" data-act="atab" data-k="${k}">${l}</button>`).join("")}</nav><main>${({ sessions: LIVE ? lSessions : aSessions, report: aReport, people: LIVE ? lPeople : aPeople, questions: LIVE ? lQuestions : aQuestions, content: aContent, messages: aMessages, settings: aSettings })[t]()}</main></div>`;
  }
  const sampleTag = `<span class="sample">Sample data</span>`;


  // ---- live admin views ----
  const fmtWhen = (iso) => new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " Central";
  function sessionPicker() {
    const list = local.admin.sessions || [];
    return `<select style="width:auto" id="sessPick" aria-label="Session">${list.map((x) => `<option value="${esc(x.id)}" ${x.id === local.admin.sid ? "selected" : ""}>${esc(fmtWhen(x.starts_at))}</option>`).join("")}</select>`;
  }
  function liveReadout(r, showup, bos) {
    if (r.readout) return `<div class="card" style="margin-top:16px;background:#fbfbff"><h3>Readout for the team</h3><p style="margin:0">${esc(r.readout)}</p></div>`;
    if (!r.joined) return "";
    const top = r.topics[0]; const drop = r.slideDrops.slice().sort((a, b) => b[1] - a[1])[0];
    const line = `Show-up was ${showup}% (${r.joined} of ${r.registered}). ${r.atOffer} were still there at the offer and ${r.stayedEnd} stayed to the end.` +
      (drop ? ` The biggest drop was "${drop[0]}" (${drop[1]} left).` : "") + (top ? ` The top question topic was ${top[0]} (${top[1]}).` : "") +
      ` ${bos} booked a shadow day or started the placement test.`;
    return `<div class="card" style="margin-top:16px;background:#fbfbff"><h3>Readout for the team</h3><p style="margin:0">${esc(line)}</p></div>`;
  }
  function setupCard() {
    const h = local.admin.health; if (!h) return "";
    const item = (ok, label, fix) => `<div class="row between" style="padding:9px 0;border-bottom:1px solid #f0f0f5;gap:12px"><span><b>${ok ? "✅" : "⬜"} ${label}</b>${ok ? "" : `<div class="small muted">${fix}</div>`}</span></div>`;
    const all = h.tables && h.livekit && h.ai;
    if (all && !local.admin.showSetup) return "";
    return `<div class="card" style="margin-bottom:16px"><h3>Setup</h3>
      ${item(h.db === "ok", "Database (Neon)", "Vercel project › Storage › Create › Neon. It adds DATABASE_URL, then redeploy.")}
      ${item(h.tables, "Tables created", h.db === "ok" ? `<button class="btn sm" style="margin-top:6px" data-act="migrate">Create the tables</button>` : "After the database is connected.")}
      ${item(h.livekit, "Live video (LiveKit)", "Add LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET in Vercel (Palmer's project or a new one at cloud.livekit.io), then redeploy.")}
      ${item(h.ai, "Answer drafts (Trilogy AI gateway)", "Add TFY_API_KEY in Vercel. Without it questions still arrive, just untagged.")}
      ${item(h.recording, "Recording", "Add REC_S3_BUCKET, REC_S3_ACCESS_KEY, REC_S3_SECRET (and REC_S3_ENDPOINT for Cloudflare R2).")}
      ${item(h.resend, "Emails (Resend)", "Add RESEND_API_KEY once alphasports.school is verified.")}
      ${item(!!(h.ctas.shadow && h.ctas.test), "Next-step links", "Add CTA_SHADOW_URL, CTA_TEST_URL and CTA_CALL_URL. Until then a click is recorded and the parent is told we'll follow up by email.")}</div>`;
  }
  function lSessions() {
    if (local.admin.error) return `<h2>${esc(local.admin.error)}</h2>`;
    if (local.admin.health && !local.admin.health.tables) return `<h2>Set up Alpha Live</h2><p class="muted">A few switches before the first session.</p>${setupCard()}`;
    const list = local.admin.sessions;
    if (!list) return `<h2>Sessions</h2><p class="muted">Loading…</p>`;
    const c = local.admin.created;
    return `<h2>Sessions</h2><p class="muted">One session list feeds the sign-up page, emails and texts. Host and moderator links are personal: share each with one person.</p>${setupCard()}
      ${c ? `<div class="card" style="margin-bottom:16px;background:#f2fff7"><b>Session created.</b><div class="small" style="margin-top:6px">Host link: <code>${esc(c.host_link)}</code><br/>Moderator link: <code>${esc(c.mod_link)}</code></div></div>` : ""}
      <div class="card" style="padding:0;overflow-x:auto"><table class="t"><tr><th>When</th><th>Status</th><th>Registered</th><th>Host</th><th></th></tr>
      ${list.length ? list.map((x) => `<tr><td><b>${esc(fmtWhen(x.starts_at))}</b><div class="tiny muted">${esc(x.id)}</div></td><td><span class="tag ${x.status === "live" ? "red" : x.status === "ended" ? "" : "blue"}">${esc(x.status)}</span></td><td>${x.registered}</td><td>${esc(x.host_name || "")}</td>
        <td style="white-space:nowrap"><a class="btn sm light" href="${esc(x.host_link)}" target="_blank">Host</a> <a class="btn sm light" href="${esc(x.mod_link)}" target="_blank">Moderator</a> <button class="btn sm light" data-act="pickSession" data-sid="${esc(x.id)}">Report</button>${x.status === "scheduled" ? ` <button class="btn sm ghost" data-act="cancelSession" data-sid="${esc(x.id)}">${local.cancelArm === x.id ? "Click again to cancel" : "Cancel"}</button>` : ""}</td></tr>`).join("") : `<tr><td colspan="5" class="muted">No sessions yet.</td></tr>`}</table></div>
      <div class="card" style="margin-top:16px"><h3>New session</h3><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">
        <div><label class="f" for="ns_date">Date</label><input id="ns_date" type="date"/></div><div><label class="f" for="ns_time">Time (Central)</label><input id="ns_time" type="time" value="18:30"/></div>
        <div><label class="f" for="ns_host">Host's name (shown to parents)</label><input id="ns_host" placeholder="First and last name"/></div></div>
        <button class="btn" style="margin-top:14px" data-act="createSession">Create session</button></div>`;
  }
  function lPeople() {
    const r = local.admin.report;
    if (!r) return `<h2>Families</h2><p class="muted">Loading…</p>`;
    return `<div class="row between wrap-it"><h2>Families</h2>${sessionPicker()}</div><div class="card" style="margin-top:12px;padding:0;overflow-x:auto"><table class="t"><tr><th>Parent</th><th>Athlete</th><th>State</th><th>Minutes</th><th>Questions</th><th>Next</th></tr>
      ${r.families.map((a) => `<tr><td><b>${esc(a[0])}</b></td><td>${esc(a[1])}</td><td>${esc(a[2])}</td><td>${a[3]}</td><td>${a[4]}</td><td>${esc(a[5])}</td></tr>`).join("") || `<tr><td colspan="6" class="muted">No registrations yet.</td></tr>`}</table></div>`;
  }
  function lQuestions() {
    const r = local.admin.report;
    if (!r) return `<h2>Questions</h2><p class="muted">Loading…</p>`;
    return `<div class="row between wrap-it"><h2>Questions</h2>${sessionPicker()}</div><p class="muted">Questions nobody answered in the room. Write the answer once; it is saved on the question for the follow-up email.</p>
      ${r.leftover.length ? r.leftover.map((q) => `<div class="qm"><div style="font-weight:500">${esc(q.text)}</div><div class="row wrap-it" style="gap:6px;margin-top:6px"><span class="tag">${esc(q.topic)}</span></div>
        <textarea id="lo_${esc(q.id)}" style="margin-top:8px" placeholder="Answer for the follow-up email"></textarea><div class="acts"><button class="btn sm" data-act="leftover" data-id="${esc(q.id)}">Save answer</button></div></div>`).join("") : `<p class="muted">Every question was answered.</p>`}`;
  }
  function aSessions() {
    const rows = [["Wed Dec 16 · 6:30 pm Central", "Live", 41, "[Host]", "Alejandro", "Scheduled"], ["Sat Dec 19 · 10:00 am Central", "Live", 23, "[Host]", "Alejandro", "Scheduled"], ["Wed Dec 23 · 6:30 pm Central", "Live", 6, "[Host]", "[Moderator]", "Scheduled"], ["On-demand cut (28 min)", "On demand", 64, "Recorded", "Questions go to email", "Published"]];
    return `<div class="row between wrap-it"><div><h2>Sessions</h2><p class="muted">Live twice a week plus the on-demand cut. One session list feeds every page, email and text, so no page ever shows a past date.</p></div>${sampleTag}</div>
      <div class="card" style="padding:0;overflow-x:auto"><table class="t"><tr><th>When</th><th>Type</th><th>Registered</th><th>Host</th><th>Moderator</th><th>Status</th><th></th></tr>
      ${rows.map((r) => `<tr><td><b>${r[0]}</b></td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td><td>${r[4]}</td><td><span class="tag ${r[5] === "Published" ? "green" : "blue"}">${r[5]}</span></td><td style="white-space:nowrap">${r[1] === "Live" ? `<a class="btn sm light" href="#studio">Host link</a> <a class="btn sm light" href="#mod">Moderator link</a>` : `<a class="btn sm light" href="#admin">Edit chapters</a>`}</td></tr>`).join("")}</table></div>
      <div class="card" style="margin-top:16px"><h3>New session</h3><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">
        <div><label class="f">Date</label><input type="date" value="2026-12-30"/></div><div><label class="f">Time (Central)</label><input type="time" value="18:30"/></div>
        <div><label class="f">Repeats</label><select><option>Every Wednesday</option><option>Every Saturday</option><option>Once</option></select></div>
        <div><label class="f">Host</label><select><option>[Host]</option></select></div><div><label class="f">Moderator</label><select><option>Alejandro</option></select></div>
        <div><label class="f">Slides and scenes</label><select><option>Open House v5 (22 scenes)</option></select></div></div>
        <div class="row wrap-it" style="margin-top:14px"><label class="row small"><input type="checkbox" checked style="width:auto"/> Record it</label><label class="row small"><input type="checkbox" checked style="width:auto"/> Replay page for people who registered</label><label class="row small"><input type="checkbox" checked style="width:auto"/> Lock the room 15 minutes after the start</label></div>
        <button class="btn" style="margin-top:14px" data-act="toastMsg" data-t="In the real app this creates the session, the LiveKit room and the host and moderator links.">Create session</button></div>`;
  }

  function aReport() {
    if (LIVE && local.admin.error) return `<h2>${esc(local.admin.error)}</h2>`;
    if (LIVE && !local.admin.report) return `<h2>Session report</h2><p class="muted">${local.admin.sessions && !local.admin.sessions.length ? "No sessions yet. Create one in Sessions." : "Loading…"}</p>`;
    const r = LIVE ? local.admin.report : D.report;
    const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
    const showup = pct(r.joined, r.registered);
    const bos = r.shadow + r.test;
    const kpi = (v, l, d) => `<div class="kpi"><div class="v">${v}</div><div class="l">${l}</div>${d ? `<div class="d muted">${d}</div>` : ""}</div>`;
    const W = 1000, H = 190, max = Math.max(1, ...r.curve), span = LIVE ? Math.max(1, r.durationMin) : 44;
    const pts = r.curve.map((y, i) => `${(i / Math.max(1, r.curve.length - 1)) * W},${H - (y / max) * (H - 20)}`).join(" ");
    const marks = LIVE ? r.marks.filter((m, i, a) => i === 0 || m[0] - a[i - 1][0] > span / 25) : [[6.5, "Demo"], [18.5, "A real week"], [30.5, "Tuition"], [31.75, "Shadow day"], [34.25, "Q&A"]];
    const funnel = [["Registered", r.registered], ["Joined live", r.joined], ["Still there at the offer", r.atOffer], ["Stayed to the end", r.stayedEnd], ["Booked or started", bos]];
    const att = LIVE ? r.families : [["Dana R.", "Jordan · 8th · Basketball", "Stayed to the end", 44, 2, "Shadow day booked"], ["Marcus T.", "Mia · 10th · Soccer", "Stayed to the end", 43, 1, "Placement test started"], ["Priya S.", "Eli · 7th · Tennis", "Left early", 19, 0, "Got the replay"], ["Kelly M.", "Ava · 9th · Volleyball", "Missed", 0, 0, "Watched the replay (62%)"], ["Jorge A.", "Mason · 11th · Baseball", "Stayed to the end", 41, 3, "Admissions call"], ["Tasha W.", "Zoe · 6th · Swimming", "Left early", 27, 1, "Got the replay"], ["Brian K.", "Caleb · 8th · Football", "Missed", 0, 0, "Next session invite"]];
    return `<div class="row between wrap-it"><div><h2>Session report</h2><p class="muted">${esc(r.session)}</p></div><div class="row">${LIVE ? sessionPicker() : sampleTag}${LIVE ? `<button class="btn sm light" data-act="exportCsv">Export CSV</button>` : `<button class="btn sm light" data-act="toastMsg" data-t="Exports every registration with state, minutes, questions, panel opens and clicks.">Export CSV</button>`}</div></div>
      <div class="kpis">${kpi(`${showup}%`, "Show-up rate", `${r.joined} of ${r.registered} registered`)}${kpi(`${r.avgMin} min`, "Average watch time", `${r.atOffer} still there at the offer (${pct(r.atOffer, r.joined)}%)`)}${kpi((r.questions / r.joined).toFixed(2), "Questions per parent", "over 0.3, so the room wasn't passive")}${kpi(`${r.cost} · ${r.screen}`, "Panel opens", "What it costs · Screen time")}
      ${kpi(bos, "Booked or started", `${r.shadow} shadow days · ${r.test} placement tests`)}${kpi(`${pct(bos, r.joined)}%`, "Booked or started ÷ attendees", "the number to move")}${kpi("n/a", "Cost per attendee", "no paid traffic yet")}${kpi(r.replay, "Replay views", `${r.late} joined late`)}</div>
      <div class="card"><div class="row between"><h3 style="margin:0">People in the room, minute by minute</h3>${r.slideDrops.length ? `<span class="tag amber">Biggest drop: ${esc(r.slideDrops.slice().sort((a, b) => b[1] - a[1])[0][0])} (−${r.slideDrops.slice().sort((a, b) => b[1] - a[1])[0][1]})</span>` : ""}</div>
        <svg viewBox="0 0 ${W} ${H + 24}" style="width:100%;height:auto;margin-top:12px"><polyline points="${pts}" fill="none" stroke="#0000ef" stroke-width="2.5"/>
        ${marks.map(([m, l], i) => { const x = (m / span) * W; return `<line x1="${x}" x2="${x}" y1="0" y2="${H}" stroke="#c9c9e3" stroke-dasharray="3 3"/><text x="${x + 4}" y="${i % 2 ? 30 : 13}" font-size="12" fill="#6b6b80">${l}</text>`; }).join("")}
        ${[0, 10, 20, 30, 40, 50, 60].filter((m) => m <= span).map((m) => `<text x="${(m / span) * W}" y="${H + 18}" font-size="11" fill="#6b6b80">${m}m</text>`).join("")}</svg></div>
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(300px,1fr));margin-top:16px">
        <div class="card" style="grid-column:span 2"><h3>From email to next step</h3><div class="funnel">${funnel.map(([l, n]) => `<div class="r"><span class="lab">${l}</span><div class="bar"><i style="width:${pct(n, r.registered)}%"></i></div><b>${n}</b></div>`).join("")}</div></div>
        <div class="card"><h3>Where parents left</h3><table class="t">${r.slideDrops.map(([s, n]) => `<tr><td>${s}</td><td style="text-align:right"><b>−${n}</b></td></tr>`).join("")}</table><p class="tiny muted" style="margin-top:8px">From the host's slide changes and the 15-second heartbeat.</p></div>
        <div class="card"><h3>What they asked about</h3>${r.topics.map(([tp, n]) => `<div style="margin:8px 0"><div class="row between small"><span>${tp}</span><b>${n}</b></div><div class="bar"><i style="width:${pct(n, r.topics[0][1])}%"></i></div></div>`).join("")}</div>
        <div class="card"><h3>How they watched</h3>${r.devices.map(([d, n]) => `<div style="margin:8px 0"><div class="row between small"><span>${d}</span><b>${n}%</b></div><div class="bar"><i style="width:${n}%"></i></div></div>`).join("")}</div></div>
      ${LIVE ? liveReadout(r, showup, bos) : `<div class="card" style="margin-top:16px;background:#fbfbff"><h3>Readout for the team</h3><p style="margin:0">Show-up was 44% and two in three were still there at the offer. The biggest drop was the tuition slide (4 left), so the next session moves "what's included" before the price. Cost was the top question topic (7), which matches the cost panel being opened 18 times. 15 families booked a shadow day or started the test, 31% of attendees. <span class="tiny muted">(Drafted by AI from the numbers above, reviewed before it's shared.)</span></p></div>`}
      <div class="card" style="margin-top:16px;padding:0;overflow-x:auto"><div style="padding:16px 16px 0"><h3>Every family</h3></div><table class="t"><tr><th>Parent</th><th>Athlete</th><th>State</th><th>Minutes</th><th>Questions</th><th>What happens next</th></tr>
        ${att.map((a) => `<tr><td><b>${a[0]}</b></td><td>${a[1]}</td><td><span class="tag ${a[2] === "Stayed to the end" ? "green" : a[2] === "Left early" ? "amber" : ""}">${a[2]}</span></td><td>${a[3]}</td><td>${a[4]}</td><td>${a[5]}</td></tr>`).join("")}</table></div>`;
  }

  function aPeople() {
    return `<h2>Families</h2><p class="muted">Every registration across sessions, with their state. Feeds the follow-up emails and texts.</p>${sampleTag}
      <div class="card" style="margin-top:12px;padding:0;overflow-x:auto"><table class="t"><tr><th>Parent</th><th>Athlete</th><th>Came from</th><th>Sessions</th><th>Latest state</th><th>Next step</th></tr>
      ${D.parents.slice(0, 10).map((p, i) => `<tr><td><b>${p}</b></td><td>${D.kids[i]} · ${6 + (i % 7)}th · ${D.sports[i % D.sports.length]}</td><td>${["Email", "Text", "Learn More page", "Placement test"][i % 4]}</td><td>${1 + (i % 2)}</td><td><span class="tag ${["green", "amber", "", "blue"][i % 4]}">${["Stayed to the end", "Left early", "Missed", "Watched the replay"][i % 4]}</span></td><td>${["Shadow day booked", "Replay sent", "Next session invite", "Placement test started"][i % 4]}</td></tr>`).join("")}</table></div>`;
  }

  function aQuestions() {
    return `<h2>Questions</h2><p class="muted">Every question from every session, tagged by topic. Leftover ones get an answer in the follow-up email, drafted from the fact sheet and approved here first.</p>${sampleTag}
      <div class="card" style="margin-top:12px"><h3>Leftover from Wednesday (3)</h3>${D.sampleQuestions.filter((q) => !q.draft && !q.dupOf).map((q) => `<div class="qm"><div style="font-weight:500">${esc(q.text)}</div><div class="row wrap-it" style="gap:6px;margin-top:6px"><span class="tag">${q.topic}</span><span class="tag amber">needs an answer</span></div><textarea style="margin-top:8px" placeholder="Write the answer once. It goes in the follow-up email and the fact sheet."></textarea><div class="acts"><button class="btn sm" data-act="toastMsg" data-t="Added to the fact sheet and queued in the follow-up email.">Approve for the follow-up email</button></div></div>`).join("")}</div>
      <div class="card" style="margin-top:16px"><h3>Approved answers (fact sheet)</h3>${D.sampleQuestions.filter((q) => q.draft).map((q) => `<div style="padding:10px 0;border-bottom:1px solid #f0f0f5"><b>${esc(q.text)}</b><div class="small muted">${esc(q.draft)}</div></div>`).join("")}</div>`;
  }

  function aContent() {
    const kinds = { slide: "Slide", poll: "Poll", "try-mastery": "Try it: 90% rule", "try-week": "Try it: build your day", "try-screen": "Try it: screen time", demo: "Screen share", clip: "Video clip" };
    return `<h2>Slides and scenes</h2><p class="muted">The deck lives in the app, so every part can be interactive: slides, polls, try-it moments, clips and screen shares. Replaces Google Slides.</p>
      <div class="row wrap-it" style="margin:10px 0 14px">${["Slide", "Poll", "Try-it moment", "Video clip", "Screen share", "Panel", "Next-step button"].map((k) => `<button class="btn sm light" data-act="toastMsg" data-t="Adds a ${k.toLowerCase()} to the deck.">+ ${k}</button>`).join("")}</div>
      <div class="card" style="padding:0;overflow-x:auto"><table class="t"><tr><th>#</th><th>Planned</th><th>Section</th><th>Type</th><th>Title</th></tr>${D.deck.map((d, i) => `<tr><td>${i + 1}</td><td>${d.t}</td><td>${esc(d.sec)}</td><td><span class="tag ${d.kind === "slide" ? "" : "blue"}">${kinds[d.kind]}</span></td><td>${esc(d.h)}</td></tr>`).join("")}</table></div>`;
  }

  function aMessages() {
    const rows = [["When they register", "Email", "Your link, add to calendar"], ["Day before", "Email", "What you'll walk out with + your link"], ["1 hour before", "Email", "Starting in an hour"], ["30 minutes before", "Text (if they opted in)", "Link only. Waiting on the texting number."], ["Within 1 hour, came live", "Email", "Your recording, your next step, answers to questions we didn't get to"], ["Within 2 hours, missed it", "Email + evening text", "We saved it for you"], ["Day 2, came live, no test yet", "Email", "Placement test"], ["Day 5, no shadow day yet", "Email", "Shadow day"], ["Watched + test finished", "Email", "Jelani's mindset session unlocks"]];
    return `<h2>Emails and texts</h2><p class="muted">Already built in Resend (switched off until alphasports.school is verified). The room sends the events; Resend sends the messages.</p>
      <div class="card" style="padding:0;overflow-x:auto"><table class="t"><tr><th>When</th><th>Channel</th><th>What</th></tr>${rows.map((r) => `<tr><td><b>${r[0]}</b></td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join("")}</table></div>`;
  }

  function aSettings() {
    const st = LIVE ? local.admin.report?.settings || {} : S.settings;
    const tg = (k, l, d) => `<label class="row between" style="padding:12px 0;border-bottom:1px solid #f0f0f5;cursor:pointer"><span><b>${l}</b><div class="small muted">${d}</div></span><input type="checkbox" style="width:auto" data-act="setting" data-k="${k}" ${st[k] ? "checked" : ""}/></label>`;
    return `<div class="row between wrap-it"><h2>Settings</h2>${LIVE ? sessionPicker() : ""}</div><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr))">
      <div class="card"><h3>In the room</h3>${tg("seen", "Show 👀 seen to parents", "On as a test. Turn it off if parents start watching their question status instead of the session.")}${tg("thumbs", "Thumbs up", "The only reaction. No emoji bar.")}${tg("hands", "Raise hand", "Lets a parent ask out loud if the host invites them on stage.")}${tg("answeredPublic", "Show typed answers to everyone", "Only answers the moderator marks for everyone. Names are never shown.")}</div>
      <div class="card"><h3>Replay video</h3><p class="small muted">What families get in the follow-up emails ("watch the recording"). The room's own recording lands here automatically once recording storage is set. Until then, paste a YouTube link (unlisted is fine) or an .mp4 link.</p>
        <input id="replayurl" data-keep="replayurl" placeholder="https://youtu.be/..." value="${esc(LIVE ? local.admin.report?.replayUrl || "" : S.replayUrl || "")}" />
        <button class="btn sm" style="margin-top:10px" data-act="saveReplay">Save replay link</button></div>
      <div class="card"><h3>Lobby videos</h3><p class="small muted">Parents who join early watch these on a loop until you go live. They start muted and can tap for sound. One per line: Title | link. YouTube links or links to .mp4 files. Nothing that says or shows Texas Sports Academy: those get skipped.</p>
        <textarea id="lobbytxt" data-keep="lobbytxt" rows="5" style="font-size:13px" placeholder="Students training | https://...mp4">${esc((LIVE ? local.admin.report?.lobby || [] : lobbyItems()).map((x) => (x.title ? x.title + " | " : "") + x.url).join("\n"))}</textarea>
        <button class="btn sm" style="margin-top:10px" data-act="saveLobby">Save lobby videos</button></div>
      <div class="card"><h3>Team and roles</h3>${[["[Host]", "Host: presents, runs the show"], ["Alejandro", "Moderator + admin"], ["Taha", "Admin"], ["Arpan", "Admin"]].map((p) => `<div class="person"><div class="av">${initials(p[0].replace(/[\[\]]/g, "") || "H")}</div><div><b>${p[0]}</b><div class="tiny muted">${p[1]}</div></div><span></span></div>`).join("")}<button class="btn sm light" style="margin-top:12px" data-act="toastMsg" data-t="Sends an invite with the right role.">Invite someone</button></div>
      <div class="card"><h3>Connected</h3>${[["LiveKit", "Live video and recording", "Needs keys"], ["Neon", "Sessions, families, questions, attendance", "Needs setup"], ["Resend", "Emails (14 templates built)", "Domain not verified"], ["PostHog", "Funnel analytics", "Pick the project"], ["Trilogy AI gateway", "Answer drafts, chapters, readouts", "Key in Vercel"]].map((c) => `<div class="row between" style="padding:10px 0;border-bottom:1px solid #f0f0f5"><span><b>${c[0]}</b><div class="small muted">${c[1]}</div></span><span class="tag amber">${c[2]}</span></div>`).join("")}</div>
      <div class="card"><h3>Look</h3><p class="small muted">Logo, colors and the welcome screen line. Matches the site: Plus Jakarta Sans and Inter, #0000EF.</p><div class="row">${["#0B0B1A", "#0000EF", "#F8F8F8"].map((c) => `<span style="width:34px;height:34px;border-radius:10px;background:${c};border:1px solid var(--line)"></span>`).join("")}</div></div></div>`;
  }

  // Same rule as src/lib/brand.ts: parents never see Texas Sports Academy (the server enforces it live; this covers the demo).
  const OFF_BRAND = /texas\s*sports\s*academy|texassportsacademy|\bTSA\b/i;
  const OFF_BRAND_NOTE = "That names Texas Sports Academy. Parents in this room only hear about Alpha Sports Academy Online.";
  const PLACEHOLDER = /\[[^\]]*\]/;
  const PLACEHOLDER_NOTE = "Fill in or remove the [bracket] part first. Parents never see unconfirmed items.";

  // ---------- lobby videos ----------
  // Parents who join early watch these on a loop until the host goes live. The player lives outside #app
  // and sits over #lobbyslot, so re-renders never restart a video.
  const lobbyItems = () => (S.lobby || (LIVE ? [] : D.lobby) || []).filter((x) => x && x.url);
  const ytId = (u) => (String(u).match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/) || [])[1] || null;
  const LOBBY = { el: null, items: [], key: "", i: 0, sound: false, yt: null, vid: null, fails: 0 };
  function ytCmd(func, args = []) { try { LOBBY.yt?.contentWindow.postMessage(JSON.stringify({ event: "command", func, args }), "*"); } catch {} }
  function lobbyStop() { if (LOBBY.el) { LOBBY.el.remove(); } Object.assign(LOBBY, { el: null, yt: null, vid: null, key: "", i: 0, fails: 0 }); }
  function lobbyNext(failed) {
    LOBBY.fails = failed ? LOBBY.fails + 1 : 0;
    if (LOBBY.fails >= LOBBY.items.length) { LOBBY.el.querySelector(".lobbycap").textContent = "The videos can't play here. We start soon."; return; }
    LOBBY.i = (LOBBY.i + 1) % LOBBY.items.length; lobbyPlay();
  }
  function lobbyPlay() {
    const it = LOBBY.items[LOBBY.i]; if (!it || !LOBBY.el) return;
    const media = LOBBY.el.querySelector(".lobbymedia");
    LOBBY.el.querySelector(".lobbycap").textContent = it.title || "";
    LOBBY.el.querySelector(".lobbycap").style.display = it.title ? "" : "none";
    const id = ytId(it.url);
    if (id) {
      if (LOBBY.vid) { LOBBY.vid.pause(); LOBBY.vid.style.display = "none"; }
      if (LOBBY.yt) { LOBBY.yt.style.display = ""; ytCmd("loadVideoById", [id]); if (LOBBY.sound) { ytCmd("unMute"); ytCmd("setVolume", [100]); } return; }
      const one = LOBBY.items.length === 1;
      const f = document.createElement("iframe");
      f.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=1&controls=0&playsinline=1&rel=0&modestbranding=1&iv_load_policy=3&enablejsapi=1&origin=${encodeURIComponent(location.origin)}${one ? `&loop=1&playlist=${id}` : ""}`;
      f.allow = "autoplay; encrypted-media; picture-in-picture"; f.title = "Lobby video"; f.setAttribute("frameborder", "0");
      f.addEventListener("load", () => { try { f.contentWindow.postMessage(JSON.stringify({ event: "listening", id: 1 }), "*"); } catch {} if (LOBBY.sound) { ytCmd("unMute"); ytCmd("setVolume", [100]); } });
      LOBBY.yt = f; media.appendChild(f);
    } else {
      if (LOBBY.yt) { ytCmd("pauseVideo"); LOBBY.yt.style.display = "none"; }
      let v = LOBBY.vid;
      if (!v) {
        v = document.createElement("video"); v.playsInline = true; v.autoplay = true; v.preload = "auto";
        v.addEventListener("ended", () => lobbyNext(false)); v.addEventListener("error", () => lobbyNext(true));
        LOBBY.vid = v; media.appendChild(v);
      }
      v.style.display = ""; v.loop = LOBBY.items.length === 1; v.muted = !LOBBY.sound; v.src = it.url;
      v.play().catch(() => { v.muted = true; LOBBY.sound = false; lobbySoundLabel(); v.play().catch(() => {}); });
    }
  }
  function lobbySoundLabel() { const b = LOBBY.el?.querySelector(".lobbysound"); if (b) b.textContent = LOBBY.sound ? "🔇 Mute" : "🔊 Tap for sound"; }
  function lobbySound() {
    LOBBY.sound = !LOBBY.sound;
    if (LOBBY.yt && LOBBY.yt.style.display !== "none") { ytCmd(LOBBY.sound ? "unMute" : "mute"); if (LOBBY.sound) { ytCmd("setVolume", [100]); ytCmd("playVideo"); } }
    if (LOBBY.vid && LOBBY.vid.style.display !== "none") { LOBBY.vid.muted = !LOBBY.sound; LOBBY.vid.play().catch(() => {}); }
    lobbySoundLabel();
  }
  function lobbyPlace() {
    const slot = document.getElementById("lobbyslot"); if (!slot || !LOBBY.el) return;
    const r = slot.getBoundingClientRect(), st = LOBBY.el.style;
    st.left = r.left + "px"; st.top = r.top + "px"; st.width = r.width + "px"; st.height = r.height + "px";
    st.borderRadius = getComputedStyle(slot.parentElement).borderRadius;
  }
  function lobbySync() {
    const slot = document.getElementById("lobbyslot");
    if (!slot) { lobbyStop(); return; }
    const items = lobbyItems(), key = JSON.stringify(items);
    if (!LOBBY.el) {
      const el = document.createElement("div"); el.className = "lobbylayer";
      el.innerHTML = `<div class="lobbymedia"></div><div class="lobbychip"><i></i>Lobby · starts in <span data-clock="start">${mmss(S.startsAt - now())}</span></div><div class="lobbybar"><span class="lobbycap"></span><button type="button" class="lobbysound">🔊 Tap for sound</button></div>`;
      el.querySelector(".lobbysound").addEventListener("click", lobbySound);
      document.body.appendChild(el); LOBBY.el = el;
    }
    if (key !== LOBBY.key) { LOBBY.items = items; LOBBY.key = key; LOBBY.i = 0; LOBBY.fails = 0; lobbyPlay(); }
    lobbySoundLabel(); lobbyPlace();
  }
  let lobbyRaf = 0;
  const lobbyPlaceSoon = () => { if (!LOBBY.el || lobbyRaf) return; lobbyRaf = requestAnimationFrame(() => { lobbyRaf = 0; lobbyPlace(); }); };
  window.addEventListener("scroll", lobbyPlaceSoon, { passive: true });
  window.addEventListener("resize", lobbyPlaceSoon);
  window.addEventListener("message", (e) => {
    if (!LOBBY.yt || e.source !== LOBBY.yt.contentWindow) return;
    let d; try { d = typeof e.data === "string" ? JSON.parse(e.data) : e.data; } catch { return; }
    if (!d) return;
    const state = d.event === "onStateChange" ? d.info : d.event === "infoDelivery" ? d.info?.playerState : undefined;
    const fresh = Date.now() - (LOBBY.lastAdv || 0) > 3000; // YouTube repeats state messages; advance once
    if (state === 0 && LOBBY.items.length > 1 && fresh) { LOBBY.lastAdv = Date.now(); lobbyNext(false); }
    else if (state === 1) LOBBY.fails = 0;
    if (d.event === "onError" && fresh) { LOBBY.lastAdv = Date.now(); lobbyNext(true); }
  });

  // ---------- render ----------
  function render() {
    const r = route();
    const kept = {}; const keepV = {};
    for (const id of ["hostcam", "screenvid"]) { const el = document.getElementById(id); if (el) { keepV[id] = el; el.remove(); } }
    document.querySelectorAll("[data-keep]").forEach((el) => { kept[el.dataset.keep] = { v: el.value, f: document.activeElement === el, s: el.selectionStart }; });
    const html = { "": product, product, email, join, room, studio: () => studio("host"), mod: () => studio("mod"), admin }[r]?.() ?? product();
    document.getElementById("app").innerHTML = html + (local.toast ? `<div class="toast">${esc(local.toast)}</div>` : "");
    document.querySelectorAll("[data-keep]").forEach((el) => { const k = kept[el.dataset.keep]; if (k) { el.value = k.v; if (k.f) { el.focus(); try { el.setSelectionRange(k.s, k.s); } catch {} } } });
    // Keep playing video elements across re-renders instead of rebuilding them (no flicker).
    for (const [id, stream] of [["hostcam", MEDIA.cam], ["screenvid", MEDIA.screen]]) {
      const el = document.getElementById(id); if (!el || !stream) continue;
      const old = keepV[id];
      if (old && old.srcObject === stream) { el.replaceWith(old); old.play().catch(() => {}); } else el.srcObject = stream;
    }
    lobbySync();
    const nx = D.deck[(S.scene ?? 0) + 1]; if (nx?.img) { const im = new Image(); im.src = `${ASSET}deck/${nx.img}`; }
    demobar();
  }

  setInterval(() => {
    document.querySelectorAll('[data-clock="live"]').forEach((e) => (e.textContent = mmss(elapsed())));
    document.querySelectorAll('[data-clock="start"]').forEach((e) => (e.textContent = mmss(S.startsAt - now())));
  }, 1000);

  function floatEmoji(e) {
    const box = document.querySelector(".floaters"); if (!box) return;
    const el = document.createElement("span"); el.className = "floater"; el.textContent = e; el.style.left = `${8 + Math.random() * 30}%`;
    box.appendChild(el); setTimeout(() => el.remove(), 2700);
  }
  const react = (e) => { floatEmoji(e); bc && bc.postMessage({ t: "react", e }); };

  // ---------- actions ----------
  const A = {
    sim: () => act((s) => { s.sim = !s.sim; s.simOwner = s.sim ? TAB : null; }),
    reset: () => { try { localStorage.removeItem(KEY); sessionStorage.removeItem(ME_KEY); } catch {} memMe = null; S = fresh(); save(); local.join = null; local.scene = {}; location.hash = "#product"; render(); },
    joinAthlete: (el) => { local.join.withAthlete = el.dataset.v === "yes"; render(); },
    sound: () => { try { const c = new AudioContext(); const o = c.createOscillator(); const g = c.createGain(); o.frequency.value = 660; g.gain.value = 0.08; o.connect(g).connect(c.destination); o.start(); setTimeout(() => { o.stop(); c.close(); }, 450); toast("Hear the beep? You're set."); } catch { toast("Sound check isn't available in this browser."); } },
    doJoin: () => {
      const j = local.join; const name = document.getElementById("jn").value.trim() || j.name; const pre = document.getElementById("jq").value.trim();
      const m = { id: "me_" + TAB, name, kid: j.kid, grade: j.grade, sport: j.sport, state: j.state, withAthlete: !!j.withAthlete };
      setMe(m);
      act((s) => {
        if (!s.viewers.find((v) => v.id === m.id)) s.viewers.push({ ...m, device: innerWidth < 800 ? "phone" : "desktop", joinedAt: Date.now(), late: s.status === "live" && Date.now() - s.liveAt > 5 * 60e3 });
        if (pre) s.questions.push(newQ(s, m, pre, guessTopic(pre), null));
      });
      location.hash = "#room";
    },
    sideTab: (el) => { local.sideTab = el.dataset.k; if (el.dataset.k === "ask") act((s) => s.questions.forEach((q) => { if (q.by === me()?.id && q.answer) q.readAt = Date.now(); })); else render(); },
    ask: () => {
      const box = document.getElementById("askbox"); const txt = box.value.trim(); if (!txt) return; const m = me();
      box.value = ""; act((s) => s.questions.push(newQ(s, m, txt, guessTopic(txt), null))); toast("Sent. We'll get to it.");
    },
    thumb: () => { react("👍"); act((s) => { s.thumbs++; }); },
    hand: () => act((s) => { const v = s.viewers.find((x) => x.id === me().id); if (v) v.handRaised = !v.handRaised; }),
    acceptStage: () => act((s) => { const v = s.viewers.find((x) => x.id === me().id); if (v) { v.onStage = true; v.invited = false; v.handRaised = false; v.muted = false; } }),
    declineStage: () => act((s) => { const v = s.viewers.find((x) => x.id === me().id); if (v) v.invited = false; }),
    leaveStage: () => act((s) => { const v = s.viewers.find((x) => x.id === me().id); if (v) v.onStage = false; }),
    panel: (el) => { const k = el.dataset.k; const opening = local.panel !== k; local.panel = opening ? k : null; if (opening) act((s) => { s.panelOpens[k]++; }); else render(); },
    ctaClick: (el) => { const k = el.dataset.k || S.cta?.key; toast(`Opens "${D.ctas[k]?.label}" right here, under the video. The session keeps playing.`); },
    vote: (el) => act((s) => { s.votes[me().id] = +el.dataset.i; }),
    mastery: (el) => { local.scene.mastery = +el.dataset.i; render(); },
    week: (el) => { const w = local.scene.week || { school: "morning", practice: 15 }; w[el.dataset.k] = el.dataset.k === "practice" ? +el.dataset.v : el.dataset.v; local.scene.week = w; render(); },
    xp: () => { const x = local.scene.xp ?? 40; local.scene.xp = x >= 120 ? 40 : x + 40; render(); },
    goLive: () => act((s) => { s.status = "live"; s.liveAt = Date.now(); s.scene = 0; }),
    end: () => { if (Date.now() - local.endArm < 3000) { local.endArm = 0; act((s) => { s.status = "ended"; s.endedAt = Date.now(); s.cta = null; s.spotlight = null; }); } else { local.endArm = Date.now(); render(); setTimeout(render, 3100); } },
    go: (el) => act((s) => { s.scene = +el.dataset.i; s.sharing = false; }),
    toggle: (el) => act((s) => { s[el.dataset.k] = !s[el.dataset.k]; }),
    layout: () => act((s) => { s.layout = { both: "cam", cam: "slides", slides: "both" }[s.layout]; }),
    realcam: async () => { if (MEDIA.cam) { MEDIA.cam.getTracks().forEach((t) => t.stop()); MEDIA.cam = null; render(); return; } try { MEDIA.cam = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); render(); } catch { toast("Camera preview isn't available in this demo window. In the real room this is the host's live camera."); } },
    share: async () => {
      if (S.sharing) { MEDIA.screen?.getTracks().forEach((t) => t.stop()); MEDIA.screen = null; act((s) => { s.sharing = false; }); return; }
      try { MEDIA.screen = await navigator.mediaDevices.getDisplayMedia({ video: true }); MEDIA.screen.getVideoTracks()[0].onended = () => { MEDIA.screen = null; act((s) => { s.sharing = false; }); }; } catch { MEDIA.screen = null; }
      act((s) => { s.sharing = true; });
    },
    pushCta: (el) => act((s) => { s.cta = el.dataset.k ? { key: el.dataset.k, ...D.ctas[el.dataset.k], at: Date.now() } : null; }),
    pushPanel: (el) => { toast(`Opens the "${D.panels[el.dataset.k].title}" panel for everyone, under the video.`); act((s) => { s.pushed = { k: el.dataset.k, at: Date.now() }; }); },
    stab: (el) => { local.tab[el.dataset.role] = el.dataset.k; render(); },
    qFilter: (el) => { local.qFilter = el.dataset.k; render(); },
    seen: (el) => act((s) => { const q = s.questions.find((x) => x.id === el.dataset.id); if (q && q.status === "new") q.status = "seen"; }),
    seenAll: () => act((s) => s.questions.forEach((q) => { if (q.status === "new") q.status = "seen"; })),
    hide: (el) => act((s) => { const q = s.questions.find((x) => x.id === el.dataset.id); if (q) q.status = "hidden"; }),
    toHost: (el) => act((s) => { const ids = [el.dataset.id, ...s.questions.filter((x) => x.dupOf === el.dataset.id).map((x) => x.id)]; s.questions.forEach((q) => { if (ids.includes(q.id)) { q.status = "live_queue"; q.order = Date.now(); } }); }),
    sendText: (el) => {
      const id = el.dataset.id; const txt = (document.getElementById("d_" + id)?.value || "").trim(); if (!txt) return toast("Write the answer first.");
      if (OFF_BRAND.test(txt)) return toast(OFF_BRAND_NOTE);
      if (PLACEHOLDER.test(txt)) return toast(PLACEHOLDER_NOTE);
      if (el.dataset.pub === "1" && OFF_BRAND.test(S.questions.find((x) => x.id === id)?.text || "")) return toast(`${OFF_BRAND_NOTE} The question names it, so answer just to them.`);
      act((s) => { const ids = [id, ...s.questions.filter((x) => x.dupOf === id).map((x) => x.id)]; s.questions.forEach((q) => { if (ids.includes(q.id)) { q.answer = txt; q.status = "answered_text"; q.public = el.dataset.pub === "1"; q.answeredAt = Date.now(); } }); });
    },
    spot: (el) => { if (S.spotlight !== el.dataset.id && OFF_BRAND.test(S.questions.find((x) => x.id === el.dataset.id)?.text || "")) return toast(`${OFF_BRAND_NOTE} Answer this one just to them, without the name.`); act((s) => { s.spotlight = s.spotlight === el.dataset.id ? null : el.dataset.id; }); },
    answeredLive: (el) => act((s) => { const ids = [el.dataset.id, ...s.questions.filter((x) => x.dupOf === el.dataset.id).map((x) => x.id)]; s.questions.forEach((q) => { if (ids.includes(q.id)) { q.status = "answered_live"; q.answeredAt = Date.now(); } }); if (s.spotlight === el.dataset.id) s.spotlight = null; }),
    moveQ: (el) => act((s) => { const lane = s.questions.filter((q) => q.status === "live_queue").sort((a, b) => (a.order ?? 0) - (b.order ?? 0)); const i = lane.findIndex((q) => q.id === el.dataset.id); const j = i + +el.dataset.d; if (j < 0 || j >= lane.length) return; const t = lane[i].order; lane[i].order = lane[j].order; lane[j].order = t; }),
    menu: (el) => { local.menu = local.menu === el.dataset.id ? null : el.dataset.id; render(); },
    pctl: (el) => { local.menu = null; act((s) => { const v = s.viewers.find((x) => x.id === el.dataset.id); if (!v) return; const k = el.dataset.k;
      if (k === "invite") v.invited = true; if (k === "mute") v.muted = !v.muted; if (k === "camoff") v.camOff = true; if (k === "unstage") { v.onStage = false; v.invited = false; } if (k === "lower") v.handRaised = false;
      if (k === "remove" || k === "block") { v.removed = true; v.onStage = false; v.blocked = k === "block"; } }); },
    chat: (el) => { const b = document.getElementById("chatbox"); const t = b.value.trim(); if (!t) return; b.value = ""; act((s) => s.chat.push({ from: el.dataset.role, text: t, at: Date.now() })); },
    atab: (el) => { local.adminTab = el.dataset.k; render(); },
    setting: (el) => act((s) => { s.settings[el.dataset.k] = el.checked; }),
    saveReplay: () => { const v = document.getElementById("replayurl")?.value.trim() || ""; act((s) => { s.replayUrl = v; }); toast(v ? "Replay link saved." : "Replay link cleared."); },
    saveLobby: () => {
      const text = document.getElementById("lobbytxt")?.value || "";
      const items = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => { const b = l.lastIndexOf("|"); return { title: b >= 0 ? l.slice(0, b).trim() : "", url: (b >= 0 ? l.slice(b + 1) : l).trim() }; }).filter((x) => /^https:\/\//.test(x.url) && !OFF_BRAND.test(x.title + " " + x.url));
      act((s) => { s.lobby = items; }); toast(items.length ? `Saved ${items.length} lobby video${items.length === 1 ? "" : "s"}.` : "No lobby videos. Parents see a simple welcome card.");
    },
    toastMsg: (el) => toast(el.dataset.t)
  };

  // ================= live mode: Neon through /api/room, video through LiveKit =================
  const auth = () => (CFG.role === "viewer" ? { t: CFG.t } : { k: CFG.k });
  const qsAuth = () => (CFG.role === "viewer" ? `t=${encodeURIComponent(CFG.t)}` : `k=${encodeURIComponent(CFG.k)}`);
  let lk = null, lkReady = false, fetching = null, refetch = false;

  async function refresh() {
    if (!LIVE || CFG.role === "admin") return;
    if (fetching) { refetch = true; return fetching; }
    fetching = (async () => {
      try {
        const r = await fetch(`/api/room?sid=${encodeURIComponent(CFG.sid)}&${qsAuth()}`, { cache: "no-store" });
        const j = await r.json();
        if (!r.ok) { S = { ...S, loading: false, error: j.error || "This link isn't valid." }; }
        else {
          skew = j.serverNow - Date.now();
          const sig = JSON.stringify({ ...j, serverNow: 0 });
          if (sig === refresh.sig) return; // nothing changed: don't redraw under the moderator's cursor
          refresh.sig = sig;
          const pushedBefore = S.pushed?.at;
          S = { ...j, loading: false };
          if (CFG.role === "viewer" && S.pushed && S.pushed.at !== pushedBefore && pushedBefore !== undefined) local.panel = S.pushed.k;
          mediaSync();
        }
      } catch { /* network blip: the next sync or poll catches up */ }
      render();
    })();
    await fetching; fetching = null;
    if (refetch) { refetch = false; refresh(); }
  }
  const jitter = () => (CFG.role === "viewer" ? Math.random() * 400 : 0);

  async function send(body) {
    try {
      const r = await fetch("/api/room", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, sid: CFG.sid, ...auth() }) });
      const j = await r.json().catch(() => ({}));
      if (j.note) toast(j.note);
      if (!r.ok) {
        const msg = { removed: "You were removed from this session.", locked: "The room is closed to new arrivals.", paused: "Questions are paused for a moment." }[j.error];
        if (msg) toast(msg);
      }
      return j;
    } finally { refresh(); }
  }

  // ---- LiveKit ----
  const LKlib = () => (window.LK ? Promise.resolve(window.LK) : new Promise((r) => window.addEventListener("lk-ready", () => r(window.LK), { once: true })));
  async function connect() {
    if (lk || CFG.role === "admin") return;
    const r = await fetch("/api/token", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sid: CFG.sid, ...auth() }) });
    if (r.status === 425) { setTimeout(connect, 30_000); return; } // doors open 15 minutes before the start
    if (!r.ok) return;
    const { url, token } = await r.json();
    const L = await LKlib();
    const room = new L.Room({ adaptiveStream: true, dynacast: true });
    lk = room;
    room.on(L.RoomEvent.DataReceived, (payload, _p, _k, topic) => {
      if (topic === "sync") setTimeout(refresh, jitter());
      if (topic === "react") { try { floatEmoji(JSON.parse(new TextDecoder().decode(payload)).e); } catch {} }
    });
    const audioBox = document.getElementById("lk-audio") || Object.assign(document.body.appendChild(document.createElement("div")), { id: "lk-audio", hidden: true });
    room.on(L.RoomEvent.TrackSubscribed, (track, pub, participant) => {
      if (track.kind === "audio") { audioBox.appendChild(track.attach()); lobbyHush(); return; }
      if (participant.identity !== "host") return;
      const stream = new MediaStream([track.mediaStreamTrack]);
      if (pub.source === L.Track.Source.ScreenShare) MEDIA.screen = stream; else MEDIA.cam = stream;
      render();
    });
    room.on(L.RoomEvent.TrackUnsubscribed, (track, pub) => {
      track.detach().forEach((el) => el.remove());
      if (track.kind === "video") { if (pub.source === L.Track.Source.ScreenShare) MEDIA.screen = null; else MEDIA.cam = null; render(); }
    });
    room.on(L.RoomEvent.AudioPlaybackStatusChanged, () => { if (!room.canPlaybackAudio) local.needSound = true; render(); });
    room.on(L.RoomEvent.Disconnected, () => { lk = null; lkReady = false; MEDIA.cam = CFG.role === "host" ? MEDIA.cam : null; render(); setTimeout(connect, 3000); });
    room.on(L.RoomEvent.Reconnecting, () => { local.reconnecting = true; render(); });
    room.on(L.RoomEvent.Reconnected, () => { local.reconnecting = false; refresh(); });
    room.on(L.RoomEvent.ParticipantPermissionsChanged, () => mediaSync());
    await room.connect(url, token);
    lkReady = true;
    if (CFG.role === "host") await hostMedia();
    mediaSync();
    render();
  }

  async function hostMedia() {
    if (!lk || CFG.role !== "host") return;
    const L = await LKlib();
    try {
      await lk.localParticipant.setCameraEnabled(!!S.cam);
      await lk.localParticipant.setMicrophoneEnabled(!!S.mic);
    } catch { toast("Allow the camera and microphone in your browser to go on air."); }
    const camPub = lk.localParticipant.getTrackPublication(L.Track.Source.Camera);
    MEDIA.cam = camPub?.track && !camPub.isMuted ? new MediaStream([camPub.track.mediaStreamTrack]) : null;
    const scr = lk.localParticipant.getTrackPublication(L.Track.Source.ScreenShare);
    MEDIA.screen = scr?.track ? new MediaStream([scr.track.mediaStreamTrack]) : null;
    render();
  }

  // A parent on stage: mic on when the host has granted it and they haven't been muted; off otherwise.
  // Parents in the lobby must not hear the host warming up: room audio plays only once the session is live.
  const lobbyHush = () => { if (CFG.role === "viewer") document.querySelectorAll("#lk-audio audio").forEach((a) => { a.muted = S.status !== "live"; }); };
  async function mediaSync() {
    lobbyHush();
    if (!lk || !lkReady || CFG.role !== "viewer") return;
    const v = S.viewers?.[0];
    const want = !!(v && v.onStage && !v.muted);
    const can = lk.localParticipant.permissions?.canPublish;
    try { await lk.localParticipant.setMicrophoneEnabled(want && !!can); } catch {}
  }

  setInterval(() => { if (LIVE && CFG.role !== "admin" && !document.hidden) refresh(); }, 20_000);
  setInterval(() => { if (LIVE && CFG.role !== "admin" && !lkReady) refresh(); }, 4_000); // no LiveKit yet: poll faster
  setInterval(() => { if (LIVE && CFG.role === "viewer" && S.joined) send({ action: "beat", visible: !document.hidden }).catch(() => {}); }, 15_000);

  // ---- admin data ----
  async function adminLoad(sid) {
    const h = { "x-admin-key": CFG.k };
    if (!local.admin.health) {
      const r = await fetch("/api/admin?action=health", { headers: h });
      if (!r.ok) { local.admin.error = "This admin link isn't valid."; render(); return; }
      local.admin.health = await r.json();
    }
    if (!local.admin.health.tables) { local.adminTab = "sessions"; render(); return; }
    if (!local.admin.sessions) {
      const r = await fetch("/api/admin?action=sessions", { headers: h });
      if (!r.ok) { local.admin.error = "This admin link isn't valid."; render(); return; }
      local.admin.sessions = (await r.json()).sessions;
    }
    const pickSid = sid || local.admin.sid || local.admin.sessions.find((x) => x.status !== "scheduled")?.id || local.admin.sessions[0]?.id;
    if (pickSid) {
      local.admin.sid = pickSid;
      const r = await fetch(`/api/admin?action=report&sid=${encodeURIComponent(pickSid)}`, { headers: h });
      if (r.ok) local.admin.report = await r.json();
    }
    render();
  }
  async function adminPost(body) {
    const r = await fetch("/api/admin", { method: "POST", headers: { "content-type": "application/json", "x-admin-key": CFG.k }, body: JSON.stringify(body) });
    return r.json().catch(() => ({}));
  }

  // Browsers only allow sound after a tap, and Safari only counts work done inside the tap itself.
  // Join is that tap: wake an audio context and play a silent clip now, so the room doesn't need "Tap for sound".
  function unlockAudio() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) { window.__alphaAC = window.__alphaAC || new AC(); window.__alphaAC.resume?.(); }
      const a = new Audio("data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=");
      a.play().catch(() => {});
    } catch {}
  }

  // ---- the live version of every action ----
  const ctaHref = (k) => (CFG.ctas || {})[k] || "";
  const L = {
    doJoin: async () => {
      unlockAudio(); // inside the tap itself, before any await, so phones count it as the parent's permission to play sound
      const j = local.join; const name = document.getElementById("jn").value.trim() || j.name; const pre = document.getElementById("jq").value.trim();
      const device = innerWidth < 700 ? "phone" : innerWidth < 1100 && matchMedia("(pointer:coarse)").matches ? "tablet" : "desktop";
      const btn = document.querySelector('[data-act="doJoin"]'); if (btn) btn.disabled = true;
      const out = await send({ action: "join", withAthlete: !!j.withAthlete, pre, name, device });
      if (out.error) return;
      connect().then(() => lk?.startAudio?.()).catch(() => {});
    },
    sideTab: (el) => { local.sideTab = el.dataset.k; render(); if (el.dataset.k === "ask") send({ action: "read" }); },
    ask: () => { const box = document.getElementById("askbox"); const text = box.value.trim(); if (!text) return; box.value = ""; toast("Sent. We'll get to it."); send({ action: "ask", text }); },
    thumb: () => { floatEmoji("👍"); send({ action: "thumb" }); },
    hand: () => send({ action: "hand", on: !S.viewers?.[0]?.handRaised }),
    acceptStage: () => { lk?.startAudio?.(); send({ action: "stage", op: "accept" }); },
    declineStage: () => send({ action: "stage", op: "decline" }),
    leaveStage: () => send({ action: "stage", op: "leave" }),
    panel: (el) => { const k = el.dataset.k; const opening = local.panel !== k; local.panel = opening ? k : null; render(); if (opening) send({ action: "panel", p: k }); },
    ctaClick: (el) => {
      const k = el.dataset.k || S.cta?.key; send({ action: "cta", p: k });
      const href = ctaHref(k);
      if (href) window.open(href, "_blank", "noopener"); else toast("Thanks, you're on the list. We'll follow up by email.");
    },
    vote: (el) => { S.votes = { ...S.votes, [S.me.id]: +el.dataset.i }; render(); send({ action: "vote", i: +el.dataset.i }); },
    goLive: () => send({ action: "golive" }),
    end: () => { if (Date.now() - local.endArm < 3000) { local.endArm = 0; send({ action: "end" }); lk?.localParticipant?.setScreenShareEnabled(false).catch(() => {}); } else { local.endArm = Date.now(); render(); setTimeout(render, 3100); } },
    go: (el) => { const i = +el.dataset.i; S.scene = i; S.sharing = false; render(); send({ action: "scene", i, title: D.deck[i]?.h || D.deck[i]?.k }); },
    toggle: async (el) => {
      const k = el.dataset.k; const v = !S[k]; S[k] = v; render();
      if (k === "rec") return send({ action: "rec", value: v });
      if (k === "mic" && lk) await lk.localParticipant.setMicrophoneEnabled(v).catch(() => {});
      if (k === "cam" && lk) { await lk.localParticipant.setCameraEnabled(v).catch(() => {}); await hostMedia(); }
      send({ action: "patch", key: k, value: v });
    },
    layout: () => { const v = { both: "cam", cam: "slides", slides: "both" }[S.layout]; S.layout = v; render(); send({ action: "patch", key: "layout", value: v }); },
    share: async () => {
      if (!lk) return toast("Connecting to the room…");
      const on = !S.sharing;
      try { await lk.localParticipant.setScreenShareEnabled(on, { audio: true }); } catch { return toast("Screen share was cancelled or blocked by the browser."); }
      await hostMedia();
      const L2 = await LKlib(); const pub = lk.localParticipant.getTrackPublication(L2.Track.Source.ScreenShare);
      pub?.track?.mediaStreamTrack?.addEventListener("ended", () => { MEDIA.screen = null; send({ action: "patch", key: "sharing", value: false }); });
      send({ action: "patch", key: "sharing", value: on });
    },
    pushCta: (el) => send({ action: "cta", cta: el.dataset.k ? { key: el.dataset.k, ...D.ctas[el.dataset.k], at: Date.now() } : null }),
    pushPanel: (el) => { toast(`Opened "${D.panels[el.dataset.k].title}" for everyone.`); send({ action: "pushPanel", p: el.dataset.k }); },
    seen: (el) => send({ action: "q", id: el.dataset.id, op: "seen" }),
    seenAll: () => send({ action: "seenAll" }),
    hide: (el) => send({ action: "q", id: el.dataset.id, op: "hide" }),
    toHost: (el) => send({ action: "q", id: el.dataset.id, op: "tohost" }),
    sendText: (el) => {
      const id = el.dataset.id; const text = (document.getElementById("d_" + id)?.value || "").trim(); if (!text) return toast("Write the answer first.");
      send({ action: "q", id, op: "text", text, pub: el.dataset.pub === "1" });
    },
    spot: (el) => send({ action: "spot", id: S.spotlight === el.dataset.id ? null : el.dataset.id }),
    answeredLive: (el) => send({ action: "q", id: el.dataset.id, op: "live" }),
    moveQ: (el) => send({ action: "q", id: el.dataset.id, op: "move", d: +el.dataset.d }),
    pctl: (el) => { local.menu = null; render(); send({ action: "person", id: el.dataset.id, op: el.dataset.k }); },
    chat: () => { const b = document.getElementById("chatbox"); const text = b.value.trim(); if (!text) return; b.value = ""; send({ action: "chat", text }); },
    saveReplay: async () => {
      const j = await adminPost({ action: "replay_link", sid: local.admin.sid, url: document.getElementById("replayurl")?.value || "" });
      if (j.error) return toast(j.error);
      toast(j.url ? "Replay link saved. The follow-up emails point to it." : "Replay link cleared."); adminLoad(local.admin.sid);
    },
    saveLobby: async () => {
      const j = await adminPost({ action: "lobby", sid: local.admin.sid, text: document.getElementById("lobbytxt")?.value || "" });
      if (j.error) return toast(j.error);
      toast(`Saved ${j.items.length} lobby video${j.items.length === 1 ? "" : "s"}.${j.skipped?.length ? ` Skipped ${j.skipped.length}: not a YouTube or video-file link, or it names Texas Sports Academy.` : ""}`);
      adminLoad(local.admin.sid);
    },
    setting: async (el) => {
      if (CFG.role !== "admin") return send({ action: "setting", name: el.dataset.k, v: el.checked });
      await adminPost({ action: "room_setting", sid: local.admin.sid, k: el.dataset.k, v: el.checked }); toast("Saved for this session."); adminLoad(local.admin.sid);
    },
    sound: () => { lk?.startAudio?.(); local.needSound = false; toast("Sound is on."); },
    copyMod: () => { const u = location.origin + S.links.mod; navigator.clipboard?.writeText(u).then(() => toast("Moderator link copied."), () => toast(u)); },
    atab: (el) => { local.adminTab = el.dataset.k; render(); },
    pickSession: (el) => { local.admin.report = null; render(); adminLoad(el.dataset.sid); local.adminTab = "report"; },
    createSession: async () => {
      const v = (id) => document.getElementById(id)?.value || "";
      const date = v("ns_date"), time = v("ns_time");
      if (!date || !time) return toast("Pick a date and time.");
      const local_ = new Date(`${date}T${time}:00`);
      // The form is in Central time; convert by asking the browser for Chicago's offset on that date.
      const tz = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", timeZoneName: "shortOffset" }).formatToParts(local_).find((p) => p.type === "timeZoneName")?.value || "GMT-6";
      const off = tz.replace("GMT", "") || "-6";
      const [hh, mm] = off.split(":"); const sign = off.startsWith("-") ? "-" : "+";
      const iso = `${date}T${time}:00${sign}${String(Math.abs(parseInt(hh, 10))).padStart(2, "0")}:${mm || "00"}`;
      const id = `${date}-${time.replace(":", "")}`;
      const out = await adminPost({ action: "create_session", id, starts_at: iso, host_name: v("ns_host") || null });
      if (out.error) return toast(out.error);
      local.admin.sessions = null; local.admin.created = out; adminLoad(id);
    },
    cancelSession: async (el) => {
      const sid = el.dataset.sid;
      if (local.cancelArm !== sid) { local.cancelArm = sid; render(); setTimeout(() => { if (local.cancelArm === sid) { local.cancelArm = null; render(); } }, 3000); return; }
      local.cancelArm = null; await adminPost({ action: "cancel_session", id: sid }); toast("Cancelled. It's off the sign-up page."); local.admin.sessions = null; adminLoad();
    },
    migrate: async () => {
      toast("Creating the tables…"); const out = await adminPost({ action: "migrate" });
      if (out.error) return toast(out.error); toast(`Done: ${out.tables.length} tables.`); local.admin.health = null; local.admin.sessions = null; adminLoad();
    },
    exportCsv: () => {
      const r = local.admin.report; if (!r) return;
      const rows = [["Parent", "Athlete", "State", "Minutes", "Questions", "Next"], ...r.families];
      const csv = rows.map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: `open-house-${local.admin.sid}.csv` });
      document.body.appendChild(a); a.click(); a.remove();
    },
    leftover: async (el) => {
      const text = document.getElementById("lo_" + el.dataset.id)?.value.trim(); if (!text) return toast("Write the answer first.");
      await adminPost({ action: "answer_leftover", id: el.dataset.id, text }); toast("Saved for the follow-up email."); adminLoad(local.admin.sid);
    },
  };
  if (LIVE) { A.atab = L.atab; }
  document.addEventListener("click", (e) => { const el = e.target.closest("[data-act]"); if (!el) { if (local.menu && !e.target.closest(".menu")) { local.menu = null; render(); } return; } if (el.tagName === "INPUT") return; e.preventDefault(); ((LIVE && L[el.dataset.act]) || A[el.dataset.act])?.(el, e); });
  document.addEventListener("change", (e) => { if (LIVE && e.target.id === "sessPick") { local.admin.report = null; render(); adminLoad(e.target.value); } });
  document.addEventListener("change", (e) => { const el = e.target.closest('input[data-act="setting"]'); if (el) (LIVE ? L.setting : A.setting)(el); });
  document.addEventListener("input", (e) => { if (e.target.dataset?.bind === "join.name" && local.join) local.join.name = e.target.value; });
  // Seen is marked with the 👀 button or 'Mark all new as seen', never on focus, so a card never moves while someone types in it.
  document.addEventListener("keydown", (e) => {
    if (route() !== "studio" || /INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return;
    const to = e.key === "ArrowRight" ? Math.min(D.deck.length - 1, S.scene + 1) : e.key === "ArrowLeft" ? Math.max(0, S.scene - 1) : null;
    if (to === null) return;
    if (LIVE) L.go({ dataset: { i: to } }); else act((s) => { s.scene = to; s.sharing = false; });
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && e.target.id === "askbox") { e.preventDefault(); (LIVE ? L : A).ask(); } if (e.key === "Enter" && e.target.id === "chatbox") { e.preventDefault(); (LIVE ? L : A).chat({ dataset: { role: route() === "mod" ? "mod" : "host" } }); } });

  function guessTopic(t) {
    const x = t.toLowerCase();
    if (/cost|price|tuition|pay|\$|afford/.test(x)) return "Cost"; if (/ncaa|college|transcript/.test(x)) return "NCAA";
    if (/practice|schedule|time|when|morning|hours/.test(x)) return "Schedule"; if (/friend|social|community/.test(x)) return "Community";
    if (/laptop|computer|ipad|tech/.test(x)) return "Tech"; if (/club|team|coach|train/.test(x)) return "Athletics"; if (/start|enroll|apply/.test(x)) return "Enrollment";
    return "Academics";
  }
  function newQ(s, m, text, topic, draft) {
    const dup = s.questions.find((q) => !q.dupOf && q.topic === topic && topic === "Cost" && /cost|tuition|price/.test(q.text.toLowerCase()) && /cost|tuition|price/.test(text.toLowerCase()));
    const known = D.sampleQuestions.find((q) => q.draft && q.topic === topic);
    return { id: "q" + s.seq++, by: m.id, name: m.name, kid: m.kid, grade: m.grade, sport: m.sport, state: m.state, text, topic, draft: draft ?? known?.draft ?? null, status: "new", at: Date.now(), dupOf: dup && dup.by !== m.id ? dup.id : null };
  }

  // ---------- simulated parents (runs in one tab only) ----------
  let tick = 0;
  setInterval(() => {
    if (!S.sim || S.simOwner !== TAB) return;
    tick++;
    act((s) => {
      const target = s.status === "live" ? 38 : 16;
      const active = s.viewers.filter((v) => !v.id.startsWith("me_"));
      if (active.length < target && s.status !== "ended") {
        const i = (active.length + 1) % D.parents.length; // index 0 is the demo parent (Dana)
        s.viewers.push({ id: "v" + s.seq++, name: D.parents[i], kid: D.kids[i], grade: `${6 + (i % 7)}th`, sport: D.sports[i % D.sports.length], state: D.states[i % D.states.length], withAthlete: Math.random() < 0.4, device: Math.random() < 0.65 ? "phone" : "desktop", joinedAt: Date.now(), late: s.status === "live" && Date.now() - s.liveAt > 60e3 });
      }
      if (s.status === "live") {
        const pool = s.viewers.filter((v) => !v.id.startsWith("me_") && !v.left && !v.removed);
        if (tick % 4 === 0 && pool.length) { const v = pick(pool); const sq = D.sampleQuestions[s.questions.filter((q) => !q.by.startsWith("me_")).length % D.sampleQuestions.length]; const q = newQ(s, v, sq.text, sq.topic, sq.draft || null); if (sq.dupOf !== undefined) { const orig = s.questions.find((x) => x.text === D.sampleQuestions[sq.dupOf].text); if (orig) q.dupOf = orig.id; } s.questions.push(q); }
        if (Math.random() < 0.35) { s.thumbs++; setTimeout(() => react("👍"), 0); }
        if (tick % 9 === 0 && pool.length) pick(pool).handRaised = true;
        if (D.deck[s.scene].kind === "poll" && pool.length) pool.slice(0, 3 + (tick % 5)).forEach((v, k) => { if (s.votes[v.id] === undefined) s.votes[v.id] = [1, 2, 1, 0, 2, 1][(k + tick) % 6]; });
        if (Math.random() < 0.15) s.panelOpens[pick(["cost", "screen"])]++;
        if (tick % 14 === 0 && pool.length > 20) pick(pool).left = true;
      }
    });
  }, 2500);

  window.addEventListener("hashchange", () => { if (LIVE) return; local.panel = null; render(); window.scrollTo(0, 0); });
  render();
  if (LIVE) {
    if (CFG.role === "admin") adminLoad();
    else refresh().then(() => { if (CFG.role !== "viewer" || S.joined) connect().catch(() => {}); });
  }
})();
