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

export function getColorSwatch(color?: string | null, hexFallback?: string | null): string {
  if (hexFallback && /^#[0-9a-fA-F]{6}$/.test(hexFallback.trim())) {
    return hexFallback.trim().toUpperCase();
  }
  const key = (color ?? '').toLowerCase().trim().replace(/[-\s]+/g, '_');
  return COLOR_SWATCH[key] ?? '#C8B9A6';
}

export function normalizeColorToken(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s_-]/g, '')
    .replace(/[-\s]+/g, '_');
}
