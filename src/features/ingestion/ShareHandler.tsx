const SHARE_DB_NAME = 'WardrobeShareInbox';
const SHARE_STORE_NAME = 'incoming';
const SHARE_KEY = 'latest';

interface RawSharedRecord {
  file: Blob | null;
  fileName: string | null;
  fileType: string | null;
  title: string;
  text: string;
  url: string;
  createdAt: number;
}

export interface SharedPayload {
  file: File | null;
  url: string | null;
}

function extractFirstUrl(candidates: Array<string | null | undefined>): string | null {
  for (const raw of candidates) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    const match = raw.match(/https?:\/\/[^\s"'<>]+/i);
    if (match?.[0]) {
      return match[0].replace(/[.,;)]+$/, '');
    }
  }
  return null;
}

/**
 * Extracts the first valid http(s) URL from Android PWA share_target query params.
 * Apps like Myntra often pass the product link inside `text` rather than `url`.
 */
export function extractSharedProductUrl(search: string = window.location.search): string | null {
  const params = new URLSearchParams(search);
  return extractFirstUrl([params.get('url'), params.get('text'), params.get('title')]);
}

export function consumeShareTarget(): string | null {
  if (typeof window === 'undefined' || window.location.pathname !== '/share') {
    return null;
  }
  const url = extractSharedProductUrl(window.location.search);
  window.history.replaceState({}, '', '/');
  return url;
}

function readAndClearInbox(): Promise<RawSharedRecord | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    const req = indexedDB.open(SHARE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SHARE_STORE_NAME)) {
        db.createObjectStore(SHARE_STORE_NAME);
      }
    };
    req.onerror = () => resolve(null);
    req.onsuccess = () => {
      const db = req.result;
      try {
        const tx = db.transaction(SHARE_STORE_NAME, 'readwrite');
        const store = tx.objectStore(SHARE_STORE_NAME);
        const getReq = store.get(SHARE_KEY);
        getReq.onsuccess = () => {
          const val = (getReq.result as RawSharedRecord | undefined) ?? null;
          if (val) {
            store.delete(SHARE_KEY);
          }
          tx.oncomplete = () => {
            db.close();
            resolve(val);
          };
        };
        getReq.onerror = () => {
          db.close();
          resolve(null);
        };
      } catch {
        db.close();
        resolve(null);
      }
    };
  });
}

/**
 * Reads any shared image or URL/text dropped into IndexedDB by the service worker's
 * POST /share handler, plus falls back to legacy GET /share query params.
 */
export async function consumeSharedPayload(): Promise<SharedPayload | null> {
  if (typeof window === 'undefined') return null;

  const isLegacyGetShare = window.location.pathname === '/share';
  const params = new URLSearchParams(window.location.search);
  const isPostShareRedirect = params.get('shared') === '1';

  if (isLegacyGetShare) {
    const url = consumeShareTarget();
    return url ? { file: null, url } : null;
  }

  // Always clean `?shared=1` from URL bar when redirected from SW
  if (isPostShareRedirect) {
    window.history.replaceState({}, '', '/');
  }

  const record = await readAndClearInbox();
  if (!record) return null;

  // Ignore stale shares older than 5 minutes
  if (Date.now() - record.createdAt > 5 * 60 * 1000) {
    return null;
  }

  const url = extractFirstUrl([record.url, record.text, record.title]);
  let file: File | null = null;
  if (record.file) {
    file = new File([record.file], record.fileName || 'shared-image.jpg', {
      type: record.fileType || record.file.type || 'image/jpeg',
    });
  }

  if (!file && !url) return null;
  return { file, url };
}
