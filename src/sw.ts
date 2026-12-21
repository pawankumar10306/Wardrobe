import { clientsClaim } from 'workbox-core';
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { NetworkOnly } from 'workbox-strategies';

declare const self: {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
  skipWaiting: () => void;
  addEventListener: (type: string, listener: (event: any) => void) => void;
};

const SHARE_DB_NAME = 'WardrobeShareInbox';
const SHARE_STORE_NAME = 'incoming';
const SHARE_KEY = 'latest';

function saveIncomingShare(payload: {
  file: Blob | null;
  fileName: string | null;
  fileType: string | null;
  title: string;
  text: string;
  url: string;
  createdAt: number;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SHARE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SHARE_STORE_NAME)) {
        db.createObjectStore(SHARE_STORE_NAME);
      }
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(SHARE_STORE_NAME, 'readwrite');
      tx.objectStore(SHARE_STORE_NAME).put(payload, SHARE_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}

// Intercept Android Web Share Target POST /share (images + URLs/text)
self.addEventListener('fetch', (event: any) => {
  const req: Request = event.request;
  if (req.method !== 'POST') return;

  let pathname = '';
  try {
    pathname = new URL(req.url).pathname;
  } catch {
    return;
  }
  if (pathname !== '/share') return;

  event.respondWith(
    (async () => {
      try {
        const formData = await req.formData();
        const rawFiles = formData.getAll('image');
        const firstImage = rawFiles.find(
          (entry): entry is File => typeof File !== 'undefined' && entry instanceof File && entry.size > 0
        );

        const title = String(formData.get('title') ?? '');
        const text = String(formData.get('text') ?? '');
        const url = String(formData.get('url') ?? '');

        await saveIncomingShare({
          file: firstImage ?? null,
          fileName: firstImage?.name || (firstImage ? 'shared-image.jpg' : null),
          fileType: firstImage?.type || (firstImage ? 'image/jpeg' : null),
          title,
          text,
          url,
          createdAt: Date.now(),
        });
      } catch {
        // Still redirect back to app even if payload couldn't be persisted
      }

      return Response.redirect('/?shared=1', 303);
    })()
  );
});

self.skipWaiting();
clientsClaim();

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

// Keep all API calls strictly network-only
registerRoute(/^\/api\/.*/i, new NetworkOnly());

// SPA navigation fallback (excluding /api/ and /share)
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/api\//, /^\/share$/],
  })
);
