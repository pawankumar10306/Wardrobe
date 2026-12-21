import type {
  CheckInAnalysisResult,
  CheckInLog,
  ItemStatus,
  ScrapedProduct,
  TaggedItemDraft,
  UserProfile,
  WardrobeBootstrap,
  WardrobeItem,
} from './types';

export const ACCESS_KEY_STORAGE = 'wardrobe_access_key';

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
  } catch {
    // ignore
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
  overrideKey?: string
): Promise<T> {
  const key = overrideKey ?? getStoredAccessKey();
  const headers = new Headers(options.headers);
  if (key) {
    headers.set('x-app-key', key);
  }
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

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
  hex_color?: string | null;
  fit?: string | null;
  rise?: string | null;
  inseam_in?: number | null;
  occasion: string[];
  image_url?: string | null;
  imageBase64?: string;
  mimeType?: string;
  source_url?: string | null;
  price?: number | null;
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
  patch: Partial<Omit<WardrobeItem, 'id' | 'created_at'>>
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
  return apiFetch<TaggedItemDraft>('/api/tag-item', {
    method: 'POST',
    body: JSON.stringify({
      imageBase64,
      mimeType,
      hintName: options?.hintName,
      source_url: options?.sourceUrl,
    }),
  });
}

export function analyzeCheckInSelfie(
  imageBase64: string,
  mimeType: string
): Promise<CheckInAnalysisResult> {
  return apiFetch<CheckInAnalysisResult>('/api/analyze-outfit', {
    method: 'POST',
    body: JSON.stringify({ imageBase64, mimeType }),
  });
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
