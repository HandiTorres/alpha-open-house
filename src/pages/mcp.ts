import type { APIRoute } from "astro";
import { keyOk } from "../lib/track";
import { TOOLS, toolByName } from "../lib/tools";

/**
 * Remote MCP server (Streamable HTTP, stateless, JSON responses) so Claude can read the open house data.
 * Add in Claude as a custom connector: <site>/mcp?key=<read key>, or send Authorization: Bearer <read key>.
 * Read only: no tool changes anything.
 */
const INSTRUCTIONS = `Alpha Live: the data for Alpha Sports Academy Online's virtual open houses (webinars) and everything around them:
site visits, open house sign-ups and attendance, questions asked, emails (Resend), texts with families (Tessa's number),
and next steps (placement test, shadow day, admissions call, deposit, enrollment). Times are UTC; the team reads Central time.
Start with "funnel" for a period, "open_houses" for sessions, "texts" with show=needs_person for families waiting on a reply.`;

export const POST: APIRoute = async ({ request }) => {
  if (!(await keyOk(request, "read")))
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Read key required (?key= or Authorization: Bearer). Make one in /admin/setup." } }),
      { status: 401, headers: { "content-type": "application/json" } });
  const body = await request.json().catch(() => null);
  if (!body) return rpcErr(null, -32700, "Parse error");
  const batch = Array.isArray(body) ? body : [body];
  const out = [];
  for (const msg of batch) {
    const r = await handle(msg);
    if (r) out.push(r);
  }
  if (!out.length) return new Response(null, { status: 202 });
  return new Response(JSON.stringify(Array.isArray(body) ? out : out[0]), { headers: { "content-type": "application/json" } });
};

export const GET: APIRoute = () => new Response("This MCP server answers POST requests only (no event stream).", { status: 405, headers: { allow: "POST" } });
export const DELETE: APIRoute = () => new Response(null, { status: 405, headers: { allow: "POST" } });

async function handle(m: any) {
  const id = m?.id ?? null;
  const isNote = m?.id === undefined;
  switch (m?.method) {
    case "initialize":
      return ok(id, {
        protocolVersion: typeof m.params?.protocolVersion === "string" ? m.params.protocolVersion : "2025-06-18",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "alpha-live", title: "Alpha Live open house data", version: "1.0.0" },
        instructions: INSTRUCTIONS,
      });
    case "notifications/initialized":
    case "notifications/cancelled":
      return null;
    case "ping":
      return ok(id, {});
    case "tools/list":
      return ok(id, { tools: TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema, annotations: { readOnlyHint: true } })) });
    case "tools/call": {
      const tool = toolByName(String(m.params?.name ?? ""));
      if (!tool) return err(id, -32602, `Unknown tool ${m.params?.name}`);
      try {
        const data = await tool.run(m.params?.arguments ?? {});
        return ok(id, { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: Array.isArray(data) ? { rows: data } : data, isError: false });
      } catch (e) {
        console.error("mcp tool", tool.name, String(e).slice(0, 300));
        return ok(id, { content: [{ type: "text", text: "The query failed. Try a smaller date range." }], isError: true });
      }
    }
    default:
      return isNote ? null : err(id, -32601, `Method not found: ${m?.method}`);
  }
}

const ok = (id: unknown, result: unknown) => ({ jsonrpc: "2.0", id, result });
const err = (id: unknown, code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });
const rpcErr = (id: unknown, code: number, message: string) => new Response(JSON.stringify(err(id, code, message)), { status: 400, headers: { "content-type": "application/json" } });
