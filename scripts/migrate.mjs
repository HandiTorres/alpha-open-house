// Applies db/schema.sql to the database in DATABASE_URL. Safe to re-run.
// Neon:  node --env-file=.env scripts/migrate.mjs
// Local: LOCAL_PG=1 DATABASE_URL=postgres://postgres@localhost:5432/postgres node scripts/migrate.mjs
import { readFileSync } from "node:fs";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
const listTables = "select table_name from information_schema.tables where table_schema = 'public' order by 1";

if (process.env.LOCAL_PG === "1") {
  const postgres = (await import("postgres")).default;
  const sql = postgres(url, { onnotice: () => {} });
  await sql.unsafe(schema);
  const rows = await sql.unsafe(listTables);
  console.log("tables:", rows.map((r) => r.table_name).join(", "));
  await sql.end();
} else {
  const { Pool } = await import("@neondatabase/serverless");
  const pool = new Pool({ connectionString: url });
  await pool.query(schema);
  const { rows } = await pool.query(listTables);
  console.log("tables:", rows.map((r) => r.table_name).join(", "));
  await pool.end();
}
