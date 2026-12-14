import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { createRequire } from "node:module";
import { env } from "./env";

let _sql: NeonQueryFunction<false, false> | null = null;

/**
 * Tagged-template SQL over Neon's HTTP driver (works in Vercel functions, no pool to manage).
 * Local dev without Neon: set LOCAL_PG=1 and point DATABASE_URL at a local Postgres; the
 * `postgres` dev dependency takes over with the same tagged-template calls.
 */
export function sql() {
  if (!_sql) {
    if (process.env.LOCAL_PG === "1") {
      const pg = localPg(env.databaseUrl());
      _sql = ((strings: TemplateStringsArray, ...values: unknown[]) => pg(strings, ...(values as never[]))) as never;
    } else {
      _sql = neon(env.databaseUrl());
    }
  }
  return _sql!;
}

let _local: ((s: TemplateStringsArray, ...v: never[]) => Promise<unknown[]>) | null = null;
function localPg(url: string) {
  if (!_local) {
    // createRequire keeps the dev-only package out of the production bundle's static imports.
    const req = createRequire(import.meta.url);
    const postgres = req("postgres") as (u: string) => (s: TemplateStringsArray, ...v: never[]) => Promise<unknown[]>;
    _local = postgres(url);
  }
  return _local;
}

export type SessionRow = {
  id: string;
  kind: "live" | "on_demand";
  title: string;
  starts_at: string;
  duration_min: number;
  host_name: string | null;
  room_name: string;
  host_key: string;
  status: "scheduled" | "live" | "ended" | "cancelled";
  went_live_at: string | null;
  ended_at: string | null;
  recording_url: string | null;
  egress_id: string | null;
  chapters: { t_sec: number; title: string; slide?: number }[] | null;
};

/** Upcoming live sessions only. Pages never show a past date (the "Keeping it fresh" rule). */
export async function upcomingSessions(limit = 4): Promise<SessionRow[]> {
  return (await sql()`
    select * from sessions
    where kind = 'live' and status in ('scheduled', 'live')
      and starts_at + (duration_min || ' minutes')::interval > now()
    order by starts_at asc
    limit ${limit}`) as SessionRow[];
}

export async function sessionById(id: string): Promise<SessionRow | null> {
  const rows = (await sql()`select * from sessions where id = ${id}`) as SessionRow[];
  return rows[0] ?? null;
}

export type RegistrationByToken = {
  registration_id: string;
  registrant_id: string;
  session_id: string;
  state: string;
  email: string;
  parent_first: string | null;
  student_first: string | null;
  grade: string | null;
};

export async function registrationByToken(token: string): Promise<RegistrationByToken | null> {
  if (!token || token.length < 20) return null;
  const rows = (await sql()`
    select r.id as registration_id, p.id as registrant_id, r.session_id, r.state,
           p.email, p.parent_first, p.student_first, p.grade
    from registrations r join registrants p on p.id = r.registrant_id
    where r.join_token = ${token}`) as RegistrationByToken[];
  return rows[0] ?? null;
}

/** Seconds since the host pressed Go live, floored to the 15-second bucket. Null before go-live. */
export function liveSecond(session: SessionRow, now = new Date()): number | null {
  if (!session.went_live_at) return null;
  const s = Math.floor((now.getTime() - new Date(session.went_live_at).getTime()) / 1000);
  return s < 0 ? null : Math.floor(s / 15) * 15;
}
