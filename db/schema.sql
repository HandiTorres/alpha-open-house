-- Alpha Sports open house: database schema (Neon Postgres)
-- Run with: npm run db:migrate   (reads DATABASE_URL)
-- Safe to re-run: every statement is IF NOT EXISTS.

create extension if not exists pgcrypto;

-- One row per open house. This table is the ONE session list that feeds every
-- page, email and text (the "Keeping it fresh" rule). Pages never show a past date.
-- The on-demand cut is a session row too (kind = 'on_demand', id = 'on-demand').
create table if not exists sessions (
  id            text primary key,              -- e.g. '2026-12-16-wed'
  kind          text not null default 'live' check (kind in ('live', 'on_demand')),
  title         text not null,
  starts_at     timestamptz not null,
  duration_min  int not null default 45,
  host_name     text,
  room_name     text not null unique,          -- LiveKit room name
  host_key      text not null default encode(gen_random_bytes(16), 'hex'), -- host console link secret
  status        text not null default 'scheduled'
                check (status in ('scheduled', 'live', 'ended', 'cancelled')),
  went_live_at  timestamptz,                   -- host pressed Go live (t = 0 for presence)
  ended_at      timestamptz,
  recording_url text,                          -- MP4/HLS for the replay page
  egress_id     text,
  chapters      jsonb,                         -- [{ "t_sec": 0, "title": "...", "slide": 1 }]
  current_slide int,
  first_pass_at timestamptz,                   -- attendance classified at end + 30 min
  final_pass_at timestamptz,                   -- and again at end + 24 h
  readout       text,                          -- AI readout for the team (admin only)
  created_at    timestamptz not null default now()
);

-- One row per parent (deduped on email).
create table if not exists registrants (
  id              uuid primary key default gen_random_uuid(),
  email           text not null unique,
  parent_first    text,
  parent_last     text,
  student_first   text,
  grade           text,
  mobile          text,
  sms_consent     boolean not null default false,
  sms_consent_at  timestamptz,
  sms_consent_text text,                       -- exact wording shown when they ticked it
  family_id       text,                        -- from the Learn More lead, when known
  test_finished_at timestamptz,                -- placement test finished (webhook from the test)
  jelani_unlocked_at timestamptz,
  source          text,                        -- utm_source or page that sent them
  utm             jsonb,
  created_at      timestamptz not null default now()
);

-- One row per parent per session. join_token is the personal link (?t=) used on the
-- live room, replay and on-demand pages, so every view is tied to a family.
create table if not exists registrations (
  id              uuid primary key default gen_random_uuid(),
  registrant_id   uuid not null references registrants(id),
  session_id      text not null references sessions(id),
  join_token      text not null unique default encode(gen_random_bytes(18), 'hex'),
  state           text not null default 'registered'
                  check (state in ('registered', 'live_full', 'live_partial', 'missed', 'replay_watched', 'dropped')),
  live_seconds    int not null default 0,
  first_seen_sec  int,                         -- first presence tick, seconds after go-live
  last_seen_sec   int,                         -- last presence tick, seconds after go-live
  replay_max_pct  real not null default 0,
  classified_at   timestamptz,
  reclassified_at timestamptz,                 -- the 24-hour pass
  reminders_sent  jsonb not null default '{}'::jsonb, -- { "day_before": ts, "hour_before": ts }
  created_at      timestamptz not null default now(),
  unique (registrant_id, session_id)
);
create index if not exists registrations_session_idx on registrations (session_id);

-- Presence: one row per viewer per 15-second bucket while the live tab is open.
-- This is the drop-off curve. t_sec = seconds since went_live_at, floored to 15.
create table if not exists presence_ticks (
  registration_id uuid not null references registrations(id),
  session_id      text not null references sessions(id),
  t_sec           int not null,
  visible         boolean not null default true,   -- tab in front or not
  primary key (registration_id, t_sec)
);
create index if not exists presence_session_idx on presence_ticks (session_id, t_sec);

-- Replay and on-demand viewing: furthest point reached, per 15-second bucket of video time.
create table if not exists watch_ticks (
  registration_id uuid not null references registrations(id),
  mode            text not null check (mode in ('replay', 'on_demand')),
  video_sec       int not null,
  primary key (registration_id, mode, video_sec)
);

-- The host's slide clicks. Lets us read drop-off per slide, not just per minute.
create table if not exists slide_marks (
  session_id text not null references sessions(id),
  t_sec      int not null,
  slide      int not null,
  title      text,
  primary key (session_id, t_sec)
);

-- Chat and questions. Questions go to the moderator queue with an AI topic and draft.
create table if not exists messages (
  id              uuid primary key default gen_random_uuid(),
  session_id      text not null references sessions(id),
  registration_id uuid references registrations(id),  -- null = host or moderator
  kind            text not null check (kind in ('chat', 'question', 'answer', 'system')),
  body            text not null,
  status          text not null default 'pending'
                  check (status in ('pending', 'visible', 'hidden', 'answered')),
  ai_topic        text,
  ai_draft        text,
  ai_duplicate_of uuid,
  t_sec           int,
  created_at      timestamptz not null default now()
);
create index if not exists messages_session_idx on messages (session_id, created_at);

-- Button clicks pushed during the session (e.g. "Book a shadow day" at minute 32).
create table if not exists cta_clicks (
  registration_id uuid not null references registrations(id),
  session_id      text not null references sessions(id),
  cta             text not null,
  t_sec           int,
  created_at      timestamptz not null default now()
);

-- Outbox: every tracking event we emit, and whether Resend and PostHog accepted it.
-- Lets us re-send after an outage and audit what each family was told.
create table if not exists events_out (
  id              bigserial primary key,
  name            text not null,              -- e.g. open_house.attended
  email           text not null,
  registration_id uuid,
  session_id      text,
  payload         jsonb not null default '{}'::jsonb,
  resend_status   text,                       -- 'ok' | error text | null (not sent yet)
  posthog_status  text,
  created_at      timestamptz not null default now(),
  unique (name, registration_id)              -- one event per family per session (no duplicate runs)
);

-- ===== Alpha Live room (Dec 14 2026): the screens in public/demo, wired to real data =====

-- Moderator link secret, the host's stage state (slide, layout, pushed button, spotlight, settings)
-- and the thumbs-up count. room_state is written only by the host and moderator.
alter table sessions add column if not exists mod_key text not null default encode(gen_random_bytes(16), 'hex');
alter table sessions add column if not exists room_state jsonb not null default '{}'::jsonb;
alter table sessions add column if not exists thumbs int not null default 0;

-- Sport and state on the parent, so questions arrive with "Ava, 7th grade, soccer, FL".
alter table registrants add column if not exists sport text;
alter table registrants add column if not exists us_state text;

-- Question workflow for the moderator queue and the parent's status line.
--   q_state: new | seen | live_queue | answered_live | answered_text | hidden
alter table messages add column if not exists q_state text not null default 'new';
alter table messages add column if not exists answer text;
alter table messages add column if not exists answer_public boolean not null default false;
alter table messages add column if not exists answered_at timestamptz;
alter table messages add column if not exists lane_order bigint;
alter table messages add column if not exists author text;          -- backstage chat: 'host' | 'mod'
alter table messages add column if not exists read_at timestamptz;  -- parent saw the answer

-- One row per parent in the live room: what the host and moderator see in People.
create table if not exists room_people (
  registration_id uuid not null references registrations(id),
  session_id      text not null references sessions(id),
  with_athlete    boolean not null default false,
  device          text,
  joined_at       timestamptz not null default now(),
  last_seen_at    timestamptz not null default now(),
  hand_raised     boolean not null default false,
  invited         boolean not null default false,
  on_stage        boolean not null default false,
  muted           boolean not null default false,
  removed         boolean not null default false,
  blocked         boolean not null default false,
  primary key (registration_id, session_id)
);

-- Poll answers, one per parent per poll scene.
create table if not exists poll_votes (
  session_id      text not null references sessions(id),
  scene           int not null,
  registration_id uuid not null references registrations(id),
  choice          int not null,
  created_at      timestamptz not null default now(),
  primary key (session_id, scene, registration_id)
);
