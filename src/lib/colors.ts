export const COLOR_SWATCH: Record<string, string> = {
  olive: '#556B2F',
  cream: '#F4EDE1',
  beige: '#D8C5A5',
  rust: '#A14232',
  navy: '#24344D',
  mustard: '#C59A3D',
  maroon: '#6E2634',
  charcoal: '#3B3E42',
  light_blue: '#9BB9D6',
  white: '#FBFBF8',
  grey: '#8C8F94',
  black: '#242220',
  sage: '#7F9478',
  khaki: '#B8A074',
  tan: '#C8A57B',
  brown: '#6B4C35',
  indigo: '#2E4068',
  blue: '#3B6EA5',
  green: '#4A7856',
  red: '#B33A3A',
  pink: '#D89AA4',
  purple: '#6B5288',
  teal: '#3B7A7A',
  yellow: '#DEC15B',
  orange: '#CF743B',
};

/**
 * Raw color names that mean the same canonical token. Single source of truth — every
 * color-matching/scoring/display consumer in the app normalizes through `normalizeColor`
 * so a value stored one way (e.g. "off-white") is treated identically everywhere.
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

/**
 * Canonicalizes any raw color string (AI output, scraped text, or free-typed user input)
 * into the lowercase_underscore token used for matching, scoring, and swatch lookup.
 * Falls back to `'neutral'` for empty/missing input.
 */
export function normalizeColor(raw?: string | null): string {
  if (!raw) return 'neutral';
  const stripped = raw.toLowerCase().trim().replace(/[^a-z0-9\s_-]/g, '');
  const cleaned = stripped.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'neutral';
  return COLOR_SYNONYMS[cleaned] ?? cleaned.replace(/\s+/g, '_');
}

/**
 * Same canonicalization as `normalizeColor`, but preserves "no value" as an empty string
 * instead of falling back to `'neutral'` — used where an empty token means "skip this",
 * e.g. an optional accent-color input field.
 */
export function normalizeColorToken(raw: string): string {
  if (!raw || !raw.trim()) return '';
  return normalizeColor(raw);
}

/** General-purpose token normalizer for non-color free text (fit, rise, sub_category, etc). */
export function normalizeToken(raw?: string | null): string {
  return (raw ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s_-]/g, '')
    .replace(/[-\s]+/g, '_');
}

export function getColorSwatch(color?: string | null, hexFallback?: string | null): string {
  if (hexFallback && /^#[0-9a-fA-F]{6}$/.test(hexFallback.trim())) {
    return hexFallback.trim().toUpperCase();
  }
  return COLOR_SWATCH[normalizeColor(color)] ?? '#C8B9A6';
}
