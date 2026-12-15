/**
 * Admin sign-in for the tracking pages: open any /admin page once with ?k=<ADMIN_KEY>; the key is swapped
 * for a 30-day cookie (a hash of the key, never the key) and removed from the address bar.
 * Changing ADMIN_KEY in Vercel signs everyone out.
 */
import { createHmac } from "node:crypto";
import type { AstroCookies } from "astro";
import { env } from "./env";
import { safeEqual } from "./track";

const COOKIE = "al_admin";
const tokenFor = (key: string) => createHmac("sha256", key).update("alpha-admin-cookie-v1").digest("hex");

function adminKey(): string | null {
  try { return env.adminKey(); } catch { return null; }
}

export function isAdmin(cookies: AstroCookies, request?: Request): boolean {
  const key = adminKey();
  if (!key) return false;
  const h = request?.headers.get("x-admin-key");
  if (h && safeEqual(h, key)) return true;
  const c = cookies.get(COOKIE)?.value;
  return !!c && safeEqual(c, tokenFor(key));
}

export function signIn(cookies: AstroCookies, url: URL) {
  cookies.set(COOKIE, tokenFor(adminKey()!), { httpOnly: true, secure: url.protocol === "https:", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
}

/** For Astro admin pages. Returns a Response to send instead of the page, or null to render it. */
export function adminGate(Astro: { url: URL; cookies: AstroCookies; request: Request }): Response | null {
  const key = adminKey();
  if (!key) return new Response("ADMIN_KEY isn't set yet. Add it in Vercel (Settings > Environment Variables) and redeploy.", { status: 503, headers: { "content-type": "text/plain" } });
  const k = Astro.url.searchParams.get("k") ?? Astro.url.searchParams.get("key");
  if (k && safeEqual(k, key)) {
    signIn(Astro.cookies, Astro.url);
    const clean = new URL(Astro.url);
    clean.searchParams.delete("k");
    clean.searchParams.delete("key");
    return new Response(null, { status: 303, headers: { location: clean.pathname + clean.search } });
  }
  if (isAdmin(Astro.cookies, Astro.request)) return null;
  return new Response("Not allowed. Open this page once with your admin link (?k=...).", { status: 401, headers: { "content-type": "text/plain" } });
}
