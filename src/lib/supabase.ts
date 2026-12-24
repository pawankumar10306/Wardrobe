import type {
  CheckInAnalysisResult,
  CheckInLog,
  ItemStatus,
  SavedOutfit,
  ScrapedProduct,
  TaggedItemDraft,
  UserProfile,
  WardrobeBootstrap,
  WardrobeItem,
} from './types';

export const ACCESS_KEY_STORAGE = 'wardrobe_access_key';
const BOOTSTRAP_CACHE_STORAGE = 'wardrobe_bootstrap_cache_v1';
// Mirrors `SIGNED_URL_TTL_SECONDS` in api/_supabase.ts (kept as a separate constant —
// see the `api -> src` bundling constraint noted next to `_normalize.ts`/`_undertone.ts`).
const SIGNED_URL_TTL_MS = 60 * 60 * 1000;

interface CachedBootstrapEnvelope extends WardrobeBootstrap {
  cachedAt?: number;
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

export function getStoredAccessKey(): string {
  try {
    return localStorage.getItem(ACCESS_KEY_STORAGE) ?? '';
  } catch {
    return '';
  }
}

export function setStoredAccessKey(key: string) {
  try {
    localStorage.setItem(ACCESS_KEY_STORAGE, key.trim());
  } catch {
    // ignore storage quota errors
  }
}

export function clearStoredAccessKey() {
  try {
    localStorage.removeItem(ACCESS_KEY_STORAGE);
    localStorage.removeItem(BOOTSTRAP_CACHE_STORAGE);
  } catch {
    // ignore
  }
}

export function readBootstrapCache(): WardrobeBootstrap | null {
  try {
    const raw = localStorage.getItem(BOOTSTRAP_CACHE_STORAGE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedBootstrapEnvelope;
    if (!parsed || !parsed.profile || !Array.isArray(parsed.items)) return null;

    // Signed image URLs expire after `SIGNED_URL_TTL_MS`. A fresh bootstrap fetch
    // normally replaces this cache within seconds, but if that fetch is slow or the
    // device is offline, strip expired URLs so items fall back to their placeholder
    // icon instead of rendering a broken (403/404) image.
    const isStale = !parsed.cachedAt || Date.now() - parsed.cachedAt > SIGNED_URL_TTL_MS;
    const items = isStale
      ? parsed.items.map((item) => ({
          ...item,
          image_url: null,
          original_image_url: null,
          neat_image_url: null,
        }))
      : parsed.items;

    // Older cached payloads predate `savedOutfits`/`recentCheckIns` — default them so
    // consumers doing `.map`/`.length` on them don't crash on a cold start.
    return {
      ...parsed,
      items,
      savedOutfits: parsed.savedOutfits ?? [],
      recentCheckIns: parsed.recentCheckIns ?? [],
    };
  } catch {
    return null;
  }
}

export function writeBootstrapCache(data: WardrobeBootstrap): void {
  try {
    const compact: CachedBootstrapEnvelope = {
      cachedAt: Date.now(),
      profile: data.profile,
      recentCheckIns: (data.recentCheckIns ?? []).slice(0, 10),
      savedOutfits: data.savedOutfits ?? [],
      items: data.items.map((item) => ({
        ...item,
        image_url: item.image_url?.startsWith('data:') ? null : item.image_url ?? null,
      })),
    };
    localStorage.setItem(BOOTSTRAP_CACHE_STORAGE, JSON.stringify(compact));
  } catch {
    // ignore quota errors
  }
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  overrideKey?: string,
  timeoutMs = 15000
): Promise<T> {
  const key = overrideKey ?? getStoredAccessKey();
  const headers = new Headers(options.headers);
  if (key) {
    headers.set('x-app-key', key);
  }
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetch(path, {
      ...options,
      headers,
      signal: options.signal ?? controller.signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      throw new ApiError('Request timed out. Please try again.', 504);
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }

  if (res.status === 401) {
    if (!overrideKey && unauthorizedHandler) {
      unauthorizedHandler();
    }
    throw new ApiError('Unauthorized — invalid access key.', 401);
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new ApiError('API endpoint unavailable (expected JSON response).', 502);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      (data as { error?: string }).error || `Request failed (${res.status})`,
      res.status
    );
  }

  return data as T;
}

export function fetchWardrobeState(overrideKey?: string): Promise<WardrobeBootstrap> {
  return apiFetch<WardrobeBootstrap>('/api/wardrobe', { method: 'GET' }, overrideKey);
}

export interface CreateItemPayload {
  name: string;
  category: WardrobeItem['category'];
  sub_category: string;
  color: string;
  secondary_colors?: string[];
  hex_color?: string | null;
  pattern?: string | null;
  fabric?: string | null;
  season?: string[];
  fit?: string | null;
  rise?: string | null;
  inseam_in?: number | null;
  is_hemmed?: boolean;
  brand?: string | null;
  size?: string | null;
  purchase_date?: string | null;
  notes?: string | null;
  occasion: string[];
  image_url?: string | null;
  imageBase64?: string;
  mimeType?: string;
  source_url?: string | null;
  price?: number | null;
  times_worn?: number;
  status: ItemStatus;
}

export function createItem(payload: CreateItemPayload): Promise<{ item: WardrobeItem }> {
  return apiFetch<{ item: WardrobeItem }>('/api/wardrobe', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateItem(
  id: string,
  patch: Partial<Omit<WardrobeItem, 'id' | 'created_at'>> & {
    imageBase64?: string;
    mimeType?: string;
    logWear?: boolean;
  }
): Promise<{ item: WardrobeItem }> {
  return apiFetch<{ item: WardrobeItem }>('/api/wardrobe', {
    method: 'PATCH',
    body: JSON.stringify({ id, ...patch }),
  });
}

export function deleteItem(id: string): Promise<{ deleted: boolean; id: string }> {
  return apiFetch<{ deleted: boolean; id: string }>(
    `/api/wardrobe?id=${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  );
}

export function generateNeatGarmentImage(
  id: string,
  autoActivate = true
): Promise<{ item: WardrobeItem }> {
  return apiFetch<{ item: WardrobeItem }>(
    '/api/neat-garment',
    {
      method: 'POST',
      body: JSON.stringify({ id, autoActivate }),
    },
    undefined,
    60000
  );
}

export function updateProfile(
  patch: Partial<UserProfile>
): Promise<{ profile: UserProfile }> {
  return apiFetch<{ profile: UserProfile }>('/api/wardrobe?resource=profile', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function scrapeProductUrl(url: string): Promise<ScrapedProduct> {
  return apiFetch<ScrapedProduct>('/api/scrape-url', {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
}

export function tagItemImage(
  imageBase64: string,
  mimeType: string,
  options?: { hintName?: string; sourceUrl?: string }
): Promise<TaggedItemDraft> {
  return apiFetch<TaggedItemDraft>(
    '/api/tag-item',
    {
      method: 'POST',
      body: JSON.stringify({
        imageBase64,
        mimeType,
        hintName: options?.hintName,
        source_url: options?.sourceUrl,
      }),
    },
    undefined,
    30000
  );
}

export function analyzeCheckInSelfie(
  imageBase64: string,
  mimeType: string
): Promise<CheckInAnalysisResult> {
  return apiFetch<CheckInAnalysisResult>(
    '/api/analyze-outfit',
    {
      method: 'POST',
      body: JSON.stringify({ imageBase64, mimeType }),
    },
    undefined,
    30000
  );
}

export function submitCheckIn(
  result: CheckInAnalysisResult
): Promise<{ log: CheckInLog; profile: UserProfile; ignored: boolean }> {
  return apiFetch<{ log: CheckInLog; profile: UserProfile; ignored: boolean }>(
    '/api/wardrobe?resource=checkin',
    {
      method: 'POST',
      body: JSON.stringify(result),
    }
  );
}

export interface CreateSavedOutfitPayload {
  name?: string | null;
  top_id?: string | null;
  bottom_id?: string | null;
  layer_id?: string | null;
  footwear_id?: string | null;
  occasion?: string | null;
  favorite?: boolean;
}

export function createSavedOutfit(
  payload: CreateSavedOutfitPayload
): Promise<{ outfit: SavedOutfit }> {
  return apiFetch<{ outfit: SavedOutfit }>('/api/wardrobe?resource=outfits', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateSavedOutfit(
  id: string,
  patch: Partial<Pick<SavedOutfit, 'name' | 'favorite' | 'occasion' | 'times_worn' | 'last_worn_at'>> & {
    logWear?: boolean;
  }
): Promise<{ outfit: SavedOutfit }> {
  return apiFetch<{ outfit: SavedOutfit }>('/api/wardrobe?resource=outfits', {
    method: 'PATCH',
    body: JSON.stringify({ id, ...patch }),
  });
}

export function deleteSavedOutfit(id: string): Promise<{ deleted: boolean; id: string }> {
  return apiFetch<{ deleted: boolean; id: string }>(
    `/api/wardrobe?resource=outfits&id=${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  );
}
