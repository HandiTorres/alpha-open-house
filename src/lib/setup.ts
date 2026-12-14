/**
 * One-click setup from the admin page: create the tables (db/schema.sql, safe to re-run)
 * and report which services are connected, so nobody needs a terminal.
 */
import { createRequire } from "node:module";
import schema from "../../db/schema.sql?raw";
import { sql } from "./db";
import { env } from "./env";
import { aiCheck } from "./ai";

export async function migrate(): Promise<string[]> {
  const list = "select table_name from information_schema.tables where table_schema = 'public' order by 1";
  if (process.env.LOCAL_PG === "1") {
    const req = createRequire(import.meta.url);
    const postgres = req("postgres") as (u: string, o?: object) => any;
    const pg = postgres(env.databaseUrl(), { onnotice: () => {} });
    await pg.unsafe(schema);
    const rows = await pg.unsafe(list);
    await pg.end();
    return rows.map((r: any) => r.table_name);
  }
  const { Pool } = await import("@neondatabase/serverless");
  const pool = new Pool({ connectionString: env.databaseUrl() });
  try {
    await pool.query(schema);
    const { rows } = await pool.query(list);
    return rows.map((r: any) => r.table_name);
  } finally {
    await pool.end();
  }
}

export async function health(deep = false) {
  const has = (k: string) => !!process.env[k];
  let db = "missing";
  let tables = false;
  if (has("DATABASE_URL")) {
    try {
      const r = (await sql()`select count(*)::int as n from information_schema.tables where table_schema = 'public' and table_name = 'room_people'`) as any[];
      db = "ok";
      tables = r[0]?.n === 1;
    } catch (e) {
      db = "error";
    }
  }
  return {
    db, tables,
    livekit: env.livekitReady(),
    recording: has("REC_S3_BUCKET") && has("REC_S3_ACCESS_KEY") && has("REC_S3_SECRET"),
    ai: has("TFY_API_KEY"),
    resend: has("RESEND_API_KEY"),
    posthog: has("POSTHOG_KEY"),
    cron: has("CRON_SECRET"),
    ctas: env.ctaUrls(),
    aiCheck: deep ? await aiCheck() : undefined,
  };
}
