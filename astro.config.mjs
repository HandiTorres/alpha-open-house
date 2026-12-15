// @ts-check
import { defineConfig } from "astro/config";
import vercel from "@astrojs/vercel";

// Server output: every page and API route runs on demand (Vercel functions).
// Astro 6.3 pinned to match the request; Astro 7 is out, upgrade with `npx @astrojs/upgrade` when Taha's site moves.
export default defineConfig({
  output: "server",
  adapter: vercel(),
  site: process.env.SITE_URL,
  security: { checkOrigin: false }, // src/middleware.ts does the same check, minus webhooks and the site beacon
});
