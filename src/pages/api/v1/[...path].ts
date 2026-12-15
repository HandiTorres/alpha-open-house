import type { APIRoute } from "astro";
import { keyOk } from "../../../lib/track";
import { toolByName, TOOLS } from "../../../lib/tools";

/**
 * Read-only API. Authorization: Bearer <read key from /admin/setup>.
 * Paths map to the same tools Claude uses (src/lib/tools.ts); query params are the tool's arguments.
 */
const ROUTES: [RegExp, string, string?][] = [
  [/^funnel$/, "funnel"], [/^sources$/, "signup_sources"], [/^open-houses$/, "open_houses"], [/^upcoming$/, "upcoming_open_houses"],
  [/^sessions\/([^/]+)$/, "session_report", "id"], [/^questions$/, "questions"], [/^emails$/, "emails"], [/^texts$/, "texts"],
  [/^texts\/([^/]+)$/, "text_thread", "phone"], [/^site$/, "site"], [/^families$/, "families"], [/^families\/([^/]+)$/, "family", "id"],
];

export const GET: APIRoute = async ({ request, params, url }) => {
  if (!(await keyOk(request, "read"))) return json({ error: "Read key required: Authorization: Bearer <key>. Make one in /admin/setup." }, 401);
  const path = String(params.path ?? "").replace(/\/+$/, "");
  if (!path) return json({ endpoints: ROUTES.map(([r, , p]) => `/api/v1/${r.source.replace(/^\^|\$$/g, "").replace("\\/([^/]+)", `/{${p}}`)}`), tools: TOOLS.map((t) => t.name) });
  for (const [re, tool, param] of ROUTES) {
    const m = path.match(re);
    if (!m) continue;
    const args: Record<string, string> = Object.fromEntries(url.searchParams);
    delete args.key;
    if (param) args[param] = decodeURIComponent(m[1]);
    try {
      return json(await toolByName(tool)!.run(args));
    } catch (e) {
      console.error("api v1", tool, String(e).slice(0, 300));
      return json({ error: "query failed" }, 500);
    }
  }
  return json({ error: "unknown endpoint", see: "/api/v1" }, 404);
};

const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o, null, 1), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
