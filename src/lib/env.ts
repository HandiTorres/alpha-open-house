/**
 * Server-side settings. Read lazily so `astro build` works without secrets;
 * a missing value fails only when the feature that needs it is used.
 * Never import this file from client-side code.
 */
function read(name: string): string | undefined {
  const v = process.env[name] ?? (import.meta.env as Record<string, string | undefined>)[name];
  return v && v.length ? v : undefined;
}

export function need(name: string): string {
  const v = read(name);
  if (!v) throw new Error(`Missing environment variable ${name} (see .env.example)`);
  return v;
}

export const env = {
  databaseUrl: () => need("DATABASE_URL"),
  siteUrl: () => read("SITE_URL") ?? "http://localhost:4321",

  livekitUrl: () => need("LIVEKIT_URL"), // wss://<project>.livekit.cloud
  livekitReady: () => !!(read("LIVEKIT_URL") && read("LIVEKIT_API_KEY") && read("LIVEKIT_API_SECRET")),
  livekitKey: () => need("LIVEKIT_API_KEY"),
  livekitSecret: () => need("LIVEKIT_API_SECRET"),

  // Trilogy AI gateway (TrueFoundry). OpenAI-compatible: POST {base}/chat/completions, Bearer key.
  tfyBaseUrl: () => read("TFY_BASE_URL") ?? "https://tfy.promptlens.trilogy.com",
  tfyKey: () => read("TFY_API_KEY"), // optional: AI features switch off without it
  aiModel: () => read("AI_MODEL") ?? "gemini-group/gemini-4-neon",
  aiModelFast: () => read("AI_MODEL_FAST") ?? read("AI_MODEL") ?? "gemini-group/gemini-4-neon",

  resendKey: () => read("RESEND_API_KEY"), // optional until the sending domain verifies
  posthogKey: () => read("POSTHOG_KEY"),
  posthogHost: () => read("POSTHOG_HOST") ?? "https://us.i.posthog.com",

  cronSecret: () => read("CRON_SECRET"), // Vercel sends it as Authorization: Bearer <CRON_SECRET>
  adminKey: () => need("ADMIN_KEY"),

  // Where the pushed next-step buttons go. Empty = the click is recorded and the parent is told we'll follow up by email.
  ctaUrls: () => ({ shadow: read("CTA_SHADOW_URL") ?? "", test: read("CTA_TEST_URL") ?? "", call: read("CTA_CALL_URL") ?? "" }),
};
