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
const SYNC_LOCK_NAME = 'wardrobe-pending-uploads-sync';

type SyncResult = { synced: Array<{ localId: string; item: WardrobeItem }> };

/**
 * Flushes all pending offline uploads to Supabase via `/api/wardrobe`, immediately deleting
 * the local record + imageBlob from IndexedDB once synced.
 *
 * Guarded two ways against duplicate uploads:
 * - `syncInFlight` (module-level boolean) blocks a second concurrent call within this tab.
 * - The Web Locks API (`navigator.locks`) blocks a second tab/window on the same device from
 *   racing this tab to read + delete the same Dexie `pending_uploads` rows, which would
 *   otherwise both see the same unsynced item and upload it twice. `ifAvailable: true` means
 *   a tab that loses the race simply skips this run instead of queuing behind it — the next
 *   `online`/mount-triggered call will pick up anything still pending.
 */
export async function syncPendingUploads(): Promise<SyncResult> {
  if (syncInFlight || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return { synced: [] };
  }

  if (typeof navigator !== 'undefined' && navigator.locks) {
    const result = await navigator.locks.request(
      SYNC_LOCK_NAME,
      { ifAvailable: true },
      (lock) => (lock ? runSync() : Promise.resolve<SyncResult>({ synced: [] }))
    );
    return result;
  }

  return runSync();
}

async function runSync(): Promise<SyncResult> {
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
        // Keep this item in queue for next retry. Stop entirely if we've actually gone
        // offline (no point retrying the rest right now); otherwise skip to the next
        // item so one permanently-failing upload can't block the whole outbox forever.
        if (typeof navigator !== 'undefined' && !navigator.onLine) break;
        continue;
      }
    }
  } finally {
    syncInFlight = false;
  }

  return { synced };
}
