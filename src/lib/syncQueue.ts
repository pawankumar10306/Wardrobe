import { db, type PendingUploadRecord } from './dexie';
import { blobToBase64 } from '../features/ingestion/imageProcessor';
import { createItem, type CreateItemPayload } from './supabase';
import type { WardrobeItem } from './types';

function makeLocalId(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? `local-${crypto.randomUUID()}`
    : `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Mirror lightweight JSON metadata (no image blobs) into IndexedDB cache.
 */
export async function syncItemsCache(items: WardrobeItem[]): Promise<void> {
  const metadataOnly = items.map((item) => ({
    ...item,
    // Keep remote URLs lightweight; never persist Blob/data URLs in metadata cache
    image_url: item.image_url?.startsWith('data:') ? null : item.image_url ?? null,
  }));
  await db.transaction('rw', db.wardrobe_items_cache, async () => {
    await db.wardrobe_items_cache.clear();
    if (metadataOnly.length > 0) {
      await db.wardrobe_items_cache.bulkPut(metadataOnly);
    }
  });
}

export async function getCachedItems(): Promise<WardrobeItem[]> {
  return db.wardrobe_items_cache.toArray();
}

export async function removeFromCache(id: string): Promise<void> {
  await db.wardrobe_items_cache.delete(id);
  await db.pending_uploads.delete(id);
}

/**
 * Saves an item online first. If offline or the request fails, queues it in Dexie `pending_uploads`
 * and mirrors metadata into `wardrobe_items_cache` with `pending_sync: true`.
 */
export async function saveItemWithOfflineQueue(
  payload: CreateItemPayload,
  imageBlob?: Blob | null
): Promise<{ item: WardrobeItem; queued: boolean }> {
  const canTryNetwork = typeof navigator === 'undefined' ? true : navigator.onLine;

  if (canTryNetwork) {
    try {
      const { item } = await createItem(payload);
      await db.wardrobe_items_cache.put({ ...item, pending_sync: false });
      return { item, queued: false };
    } catch {
      // Fall through to offline outbox queue
    }
  }

  const localId = makeLocalId();
  const createdAt = new Date().toISOString();
  const itemMeta: Omit<WardrobeItem, 'image_url'> = {
    id: localId,
    name: payload.name,
    category: payload.category,
    sub_category: payload.sub_category,
    color: payload.color,
    secondary_colors: payload.secondary_colors ?? [],
    hex_color: payload.hex_color ?? null,
    fit: payload.fit ?? null,
    rise: payload.rise ?? null,
    inseam_in: payload.inseam_in ?? null,
    occasion: payload.occasion,
    source_url: payload.source_url ?? null,
    price: payload.price ?? null,
    status: payload.status,
    created_at: createdAt,
    pending_sync: true,
  };

  const record: PendingUploadRecord = {
    id: localId,
    payload: itemMeta,
    imageBlob: imageBlob ?? null,
    mimeType: payload.mimeType,
    externalImageUrl: payload.image_url ?? null,
    created_at: createdAt,
  };

  await db.pending_uploads.put(record);
  await db.wardrobe_items_cache.put({
    ...itemMeta,
    image_url: payload.image_url ?? null,
  });

  return {
    item: {
      ...itemMeta,
      image_url: payload.image_url ?? null,
    },
    queued: true,
  };
}

let syncInFlight = false;

/**
 * Flushes all pending offline uploads to Supabase via `/api/wardrobe`, immediately deleting
 * the local record + imageBlob from IndexedDB once synced.
 */
export async function syncPendingUploads(): Promise<{
  synced: Array<{ localId: string; item: WardrobeItem }>;
}> {
  if (syncInFlight || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return { synced: [] };
  }

  syncInFlight = true;
  const synced: Array<{ localId: string; item: WardrobeItem }> = [];

  try {
    const pending = await db.pending_uploads.orderBy('created_at').toArray();
    for (const rec of pending) {
      try {
        const imageBase64 = rec.imageBlob ? await blobToBase64(rec.imageBlob) : undefined;
        const { item } = await createItem({
          name: rec.payload.name,
          category: rec.payload.category,
          sub_category: rec.payload.sub_category,
          color: rec.payload.color,
          secondary_colors: rec.payload.secondary_colors ?? [],
          hex_color: rec.payload.hex_color ?? null,
          fit: rec.payload.fit ?? null,
          rise: rec.payload.rise ?? null,
          inseam_in: rec.payload.inseam_in ?? null,
          occasion: rec.payload.occasion,
          imageBase64,
          mimeType: imageBase64 ? rec.mimeType || 'image/webp' : undefined,
          image_url: !imageBase64 ? rec.externalImageUrl ?? undefined : undefined,
          source_url: rec.payload.source_url ?? null,
          price: rec.payload.price ?? null,
          status: rec.payload.status,
        });

        // Immediately delete local record + Blob after successful upload
        await db.pending_uploads.delete(rec.id);
        await db.wardrobe_items_cache.delete(rec.id);
        await db.wardrobe_items_cache.put({ ...item, pending_sync: false });

        synced.push({ localId: rec.id, item });
      } catch {
        // Keep in queue for next online retry
        break;
      }
    }
  } finally {
    syncInFlight = false;
  }

  return { synced };
}
