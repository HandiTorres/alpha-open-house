// Small display helpers for the admin pages. Times show in Central, like every other team screen.
export const num = (n: unknown) => (n == null ? "–" : Number(n).toLocaleString("en-US"));
export const pct = (n: unknown) => (n == null ? "–" : `${n}%`);
export const when = (d: unknown) =>
  d ? new Date(String(d)).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "–";
export const dayOf = (d: unknown) =>
  d ? new Date(String(d)).toLocaleDateString("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" }) : "–";
export function ago(d: unknown) {
  if (!d) return "–";
  const s = (Date.now() - new Date(String(d)).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}
export const phoneFmt = (p: unknown) => {
  const d = String(p ?? "").replace(/\D/g, "");
  return d.length === 11 && d.startsWith("1") ? `(${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}` : String(p ?? "");
};
export const name = (f: any) =>
  f ? [f.parent_first, f.parent_last ? `${String(f.parent_last)[0]}.` : ""].filter(Boolean).join(" ") || f.email || "Family" : "Unknown family";
export const athlete = (f: any) => (f ? [f.student_first, f.grade ? `${f.grade} grade` : "", f.sport].filter(Boolean).join(" · ") : "");
export const bar = (n: number, max: number) => `${max ? Math.max(2, Math.round((n / max) * 100)) : 0}%`;
