/** Shared request-body parsing helpers used across the `api/wardrobe` resource handlers. */

export const MAX_UPLOAD_BYTES = 500 * 1024; // 500 KB strict safety cap (target is 40-100 KB WebP)

export function normalizeMime(mime?: string): { mime: string; ext: string } {
  if (mime === 'image/jpeg') return { mime: 'image/jpeg', ext: 'jpg' };
  if (mime === 'image/png') return { mime: 'image/png', ext: 'png' };
  return { mime: 'image/webp', ext: 'webp' };
}

export function parseNullableDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

export function parseStatus(raw: unknown): 'owned' | 'wishlist' | 'archived' {
  if (raw === 'wishlist') return 'wishlist';
  if (raw === 'archived') return 'archived';
  return 'owned';
}

export function parseOptionalText(raw: unknown, maxLen: number): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed.slice(0, maxLen) : null;
}
