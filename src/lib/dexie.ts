import Dexie, { type Table } from 'dexie';
import type { WardrobeItem } from './types';

export interface PendingUploadRecord {
  id: string;
  payload: Omit<WardrobeItem, 'image_url'>;
  imageBlob?: Blob | null;
  mimeType?: string;
  externalImageUrl?: string | null;
  created_at: string;
}

/**
 * Lightweight metadata-only cache record (no image Blobs) so Pair & Buy work offline in <50 KB.
 */
export type CachedWardrobeItem = Omit<WardrobeItem, 'image_url'> & {
  image_url?: string | null;
};

class PersonalWardrobeDB extends Dexie {
  pending_uploads!: Table<PendingUploadRecord, string>;
  wardrobe_items_cache!: Table<CachedWardrobeItem, string>;

  constructor() {
    super('PersonalWardrobeDB');
    this.version(1).stores({
      pending_uploads: 'id, created_at',
      wardrobe_items_cache: 'id, category, sub_category, color, status',
    });
  }
}

export const db = new PersonalWardrobeDB();
