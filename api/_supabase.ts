import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const STORAGE_BUCKET = 'wardrobe-items';
export const SIGNED_URL_TTL_SECONDS = 3600; // 1 hour

let cachedClient: SupabaseClient | null = null;
let cachedKey: string | null = null;

export function getServiceSupabase(): SupabaseClient {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variable.');
  }

  const cacheSignature = `${url}:${serviceKey.slice(-8)}`;
  if (!cachedClient || cachedKey !== cacheSignature) {
    cachedClient = createClient(url, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    cachedKey = cacheSignature;
  }

  return cachedClient;
}

export async function attachSignedUrls<
  T extends {
    storage_path?: string | null;
    neat_storage_path?: string | null;
    active_image?: string | null;
    image_url?: string | null;
  }
>(
  supabase: SupabaseClient,
  items: T[]
): Promise<(T & { original_image_url?: string | null; neat_image_url?: string | null })[]> {
  const paths = Array.from(
    new Set(
      items
        .flatMap((item) => [item.storage_path, item.neat_storage_path])
        .filter((p): p is string => typeof p === 'string' && p.length > 0)
    )
  );

  if (paths.length === 0) {
    return items.map((item) => ({
      ...item,
      original_image_url: item.image_url ?? null,
      neat_image_url: null,
    }));
  }

  const { data, error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .createSignedUrls(paths, SIGNED_URL_TTL_SECONDS);

  if (error || !data) {
    return items;
  }

  const urlMap = new Map<string, string>();
  for (const entry of data) {
    if (entry.path && entry.signedUrl) {
      urlMap.set(entry.path, entry.signedUrl);
    }
  }

  return items.map((item) => {
    const originalUrl =
      (item.storage_path ? urlMap.get(item.storage_path) : null) ?? item.image_url ?? null;
    const neatUrl = item.neat_storage_path ? (urlMap.get(item.neat_storage_path) ?? null) : null;
    const displayUrl =
      item.active_image === 'neat' && neatUrl ? neatUrl : originalUrl;

    return {
      ...item,
      original_image_url: originalUrl,
      neat_image_url: neatUrl,
      image_url: displayUrl,
    };
  });
}
