import type { APIRoute } from "astro";
import { sql } from "../../lib/db";
import { isAdmin } from "../../lib/adminauth";
import { createKey, ensureSchema, normPhone, recordMilestone } from "../../lib/track";
import { readPendingTexts } from "../../lib/textread";
import { parseCsv, stepFromStatus } from "../../lib/csv";

/** Tracking admin actions (admin cookie or x-admin-key; JSON only, so other sites can't post here). */
export const POST: APIRoute = async ({ request, cookies }) => {
  if (!isAdmin(cookies, request)) return json({ error: "not allowed" }, 401);
  if (!(request.headers.get("content-type") ?? "").includes("application/json")) return json({ error: "JSON only" }, 415);
  const b = (await request.json().catch(() => ({}))) as Record<string, any>;
  await ensureSchema();

  switch (b.action) {
    case "create_key": {
      const kind = b.kind === "ingest" ? "ingest" : "read";
      const name = String(b.name ?? "").trim();
      if (!name) return json({ error: "Give the key a name (who or what uses it)." }, 400);
      return json({ ok: true, key: await createKey(name, kind), kind, name });
    }
    case "revoke_key":
      await sql()`update api_keys set revoked_at = now() where id = ${b.id} and revoked_at is null`;
      return json({ ok: true });
    case "handle_thread": {
      const phone = normPhone(b.phone);
      if (!phone) return json({ error: "phone" }, 400);
      await sql()`update sms_messages set handled_at = now(), handled_by = ${String(b.by ?? "admin").slice(0, 40)}
                  where phone = ${phone} and direction = 'in' and handled_at is null`;
      return json({ ok: true });
    }
    case "read_texts":
      return json({ ok: true, read: await readPendingTexts(30) });
    case "add_milestone":
      return json(await recordMilestone({ type: b.type, email: b.email, phone: b.phone, at: b.at, source: "admin" }));
    case "import_csv": {
      const rows = parseCsv(String(b.csv ?? ""));
      if (!rows.length) return json({ error: "Paste a CSV with a header row (email, phone, status or type, date, id)." }, 400);
      if (rows.length > 5000) return json({ error: "Up to 5,000 rows at a time." }, 400);
      const source = String(b.source ?? "import").slice(0, 30) || "import";
      let saved = 0, duplicates = 0;
      const errors: string[] = [];
      for (const [i, r] of rows.entries()) {
        const type = r.type ? (stepFromStatus(r.type) ?? r.type) : r.status ? stepFromStatus(r.status) : b.default_type;
        if (!type) { errors.push(`row ${i + 2}: no type or status we know ("${r.status ?? ""}")`); continue; }
        const res = await recordMilestone({
          type, email: r.email ?? r.parent_email, phone: r.phone ?? r.mobile ?? r.parent_phone,
          at: r.date || r.at || r.updated_at || r.enrolled_at || undefined, ext_id: r.id || r.student_id || r.lead_id || `${type}:${r.email ?? r.phone}`, source,
        });
        if (!res.ok) errors.push(`row ${i + 2}: ${res.error}`);
        else if (res.duplicate) duplicates++;
        else saved++;
      }
      await sql()`insert into imports (kind, filename, rows_in, rows_saved, note) values ('milestones', ${String(b.filename ?? "pasted").slice(0, 120)},
                  ${rows.length}, ${saved}, ${errors.slice(0, 20).join("; ") || null})`;
      return json({ ok: errors.length === 0, rows: rows.length, saved, duplicates, errors: errors.slice(0, 50) });
    }
  }
  return json({ error: "unknown action" }, 400);
};

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
