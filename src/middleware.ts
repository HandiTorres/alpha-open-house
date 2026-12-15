import { defineMiddleware } from "astro:middleware";

/**
 * Cross-site form protection for the admin and room (replaces Astro's checkOrigin, which would also block
 * webhooks and the site beacon). Webhooks, intake endpoints, the beacon, /api/v1 and /mcp check their own keys or signatures.
 */
const OPEN = [/^\/api\/hooks\//, /^\/api\/ingest\//, /^\/api\/t$/, /^\/api\/v1\//, /^\/mcp$/, /^\/api\/livekit-webhook$/, /^\/api\/test-finished$/];
const FORMISH = /^(application\/x-www-form-urlencoded|multipart\/form-data|text\/plain)/i;

export const onRequest = defineMiddleware(async (ctx, next) => {
  const { request, url } = ctx;
  if (!["GET", "HEAD", "OPTIONS"].includes(request.method) && !OPEN.some((r) => r.test(url.pathname))) {
    const type = request.headers.get("content-type") ?? "";
    const origin = request.headers.get("origin");
    if (FORMISH.test(type) && origin !== url.origin) return new Response("Cross-site request blocked", { status: 403 });
  }
  return next();
});
