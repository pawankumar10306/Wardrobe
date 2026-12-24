/**
 * Self-contained token & color normalization helpers for Vercel API routes.
 * Mirrors `src/lib/colors.ts` without cross-directory `api -> src` imports.
 */
const COLOR_SYNONYMS: Record<string, string> = {
  'off-white': 'cream',
  'off white': 'cream',
  ivory: 'cream',
  'sky blue': 'light_blue',
  sky: 'light_blue',
  gray: 'grey',
  burgundy: 'maroon',
  wine: 'maroon',
  'dark blue': 'navy',
  'dark jeans': 'indigo',
  denim: 'indigo',
  stone: 'beige',
  sand: 'beige',
  slate: 'charcoal',
};

export function normalizeColor(raw?: string | null): string {
  if (!raw) return 'neutral';
  const stripped = raw.toLowerCase().trim().replace(/[^a-z0-9\s_-]/g, '');
  const cleaned = stripped.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'neutral';
  return COLOR_SYNONYMS[cleaned] ?? cleaned.replace(/\s+/g, '_');
}

export function normalizeToken(raw?: string | null): string {
  return (raw ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s_-]/g, '')
    .replace(/[-\s]+/g, '_');
}

export function sanitizeSecondaryColors(raw: unknown, primaryColor: string): string[] {
  if (!Array.isArray(raw)) return [];
  const primary = normalizeColor(primaryColor);
  const seen = new Set<string>(primary ? [primary] : []);
  const out: string[] = [];
  for (const entry of raw) {
    const rawStr = String(entry ?? '').trim();
    if (!rawStr) continue;
    const c = normalizeColor(rawStr);
    if (c && c !== 'neutral' && !seen.has(c)) {
      seen.add(c);
      out.push(c);
      if (out.length >= 3) break;
    }
  }
  return out;
}

const VALID_SEASONS = new Set(['summer', 'monsoon', 'winter', 'all_season']);

export function sanitizeSeasonArray(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length === 0) return ['all_season'];
  const out = Array.from(
    new Set(
      raw
        .map((s) => normalizeToken(String(s ?? '')))
        .filter((s) => VALID_SEASONS.has(s))
    )
  );
  return out.length > 0 ? out : ['all_season'];
}
