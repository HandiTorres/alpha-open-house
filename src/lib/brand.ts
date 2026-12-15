// Parents in the Alpha Sports Academy Online open house never see or hear Texas Sports Academy.
// Alejandro's rule (Dec 9 2026, repeated Dec 14): footage and answers can talk about the school model,
// but nothing that names Texas Sports Academy. This check runs on everything a parent can see that
// the team or the AI writes: answer drafts, answers, questions put on screen, lobby video titles.

const OFF_BRAND = /texas\s*sports\s*academy|texassportsacademy|\bTSA\b/i;

export const OFF_BRAND_NOTE = "That names Texas Sports Academy. Parents in this room only hear about Alpha Sports Academy Online.";

export function offBrand(...texts: (string | null | undefined)[]): boolean {
  return texts.some((t) => !!t && OFF_BRAND.test(t));
}

// Unconfirmed facts live in [brackets] (tuition details, dates, "Arpan to confirm"). They never reach parents.
const PLACEHOLDER = /\[[^\]]*\]/;

export const PLACEHOLDER_NOTE = "Fill in or remove the [bracket] part first. Parents never see unconfirmed items.";

export function hasPlaceholder(...texts: (string | null | undefined)[]): boolean {
  return texts.some((t) => !!t && PLACEHOLDER.test(t));
}
