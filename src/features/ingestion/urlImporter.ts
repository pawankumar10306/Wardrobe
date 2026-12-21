import { scrapeProductUrl } from '../../lib/supabase';
import type { ScrapedProduct } from '../../lib/types';

export function isValidShoppingUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function importProductFromUrl(rawUrl: string): Promise<ScrapedProduct> {
  const cleaned = rawUrl.trim();
  if (!isValidShoppingUrl(cleaned)) {
    throw new Error('Please paste a valid http(s) product link.');
  }
  return scrapeProductUrl(cleaned);
}
