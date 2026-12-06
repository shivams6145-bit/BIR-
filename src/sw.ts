import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from 'workbox-precaching';
import { registerRoute, setCatchHandler } from 'workbox-routing';
import { CacheFirst, NetworkFirst, NetworkOnly, StaleWhileRevalidate } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';

declare global {
  interface Window {
    __WB_MANIFEST: Array<{ url: string; revision: string | null } | string>;
  }
}

interface SwGlobalScope {
  skipWaiting: () => Promise<void>;
  addEventListener: (
    type: string,
    listener: (event: Event & { waitUntil?: (p: Promise<unknown>) => void }) => void
  ) => void;
}

const sw = globalThis as unknown as SwGlobalScope;

const OFFLINE_CACHE = 'bir-offline-fallback-v1';
const OFFLINE_FALLBACK_URL = '/offline.html';
const STALE_DEV_CACHES = new Set([
  'aism-static-assets-v1',
  'aism-static-assets-v2',
  'aism-pages-v1',
  'aism-pages-v2',
  'aism-offline-fallback-v1',
  'aism-offline-fallback-v2',
  'aism-public-catalog-v1',
  'aism-images-v1',
  'aism-google-fonts-v1',
]);

const PUBLIC_CATALOG_API_PATHS = new Set([
  '/api/categories',
  '/api/services',
  '/api/workers',
  '/api/machines',
]);

const isViteDevPath = (url: URL) =>
  url.pathname.startsWith('/@') ||
  url.pathname.startsWith('/src/') ||
  url.pathname.startsWith('/node_modules/') ||
  url.pathname.startsWith('/dev-sw.js');

const manifestEntries = self.__WB_MANIFEST;
const isProdBuild = Array.isArray(manifestEntries) && manifestEntries.length > 0;

cleanupOutdatedCaches();
if (isProdBuild) {
  precacheAndRoute(manifestEntries);
}
clientsClaim();

sw.addEventListener('install', (event) => {
  void sw.skipWaiting();
  if (typeof event.waitUntil === 'function') {
    event.waitUntil(
      caches
        .open(OFFLINE_CACHE)
        .then((cache) => cache.add(OFFLINE_FALLBACK_URL))
        .catch(() => undefined)
    );
  }
});

sw.addEventListener('activate', (event) => {
  if (typeof event.waitUntil === 'function') {
    event.waitUntil(
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((k) => STALE_DEV_CACHES.has(k) || (!isProdBuild && k.startsWith('workbox-precache')))
              .map((k) => caches.delete(k))
          )
        )
        .catch(() => undefined)
    );
  }
});

// Never cache private/authenticated APIs, auth endpoints, payments, or admin routes
registerRoute(
  ({ url }) => url.pathname.startsWith('/api/') && !PUBLIC_CATALOG_API_PATHS.has(url.pathname),
  new NetworkOnly()
);

// Never cache uploaded KYC / private files
registerRoute(
  ({ url }) => url.pathname.startsWith('/uploads/'),
  new NetworkOnly()
);

// Never cache Vite dev modules or HMR endpoints
registerRoute(({ url }) => isViteDevPath(url), new NetworkOnly());

// Public read-only marketplace catalog can fall back to cache when offline
registerRoute(
  ({ url, request }) => request.method === 'GET' && PUBLIC_CATALOG_API_PATHS.has(url.pathname),
  new NetworkFirst({
    cacheName: 'bir-public-catalog-v1',
    networkTimeoutSeconds: 4,
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({ maxEntries: 32, maxAgeSeconds: 60 * 60 * 24 }),
    ],
  })
);

// Navigation requests: in production, NetworkFirst + cache; in dev, direct network with offline.html fallback
const prodNavigationStrategy = new NetworkFirst({
  cacheName: 'bir-pages-v1',
  networkTimeoutSeconds: 5,
  plugins: [
    new CacheableResponsePlugin({ statuses: [200] }),
    new ExpirationPlugin({ maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 7 }),
  ],
});

registerRoute(
  ({ request }) => request.mode === 'navigate',
  async (options) => {
    try {
      if (isProdBuild) {
        const response = await prodNavigationStrategy.handle(options);
        if (response) return response;
      } else {
        return await fetch(options.request);
      }
    } catch {
      // Fall through to cached offline fallback page
    }

    const offlineCache = await caches.open(OFFLINE_CACHE);
    const offlinePage =
      (isProdBuild ? await matchPrecache(OFFLINE_FALLBACK_URL) : undefined) ||
      (await offlineCache.match(OFFLINE_FALLBACK_URL)) ||
      (await caches.match(OFFLINE_FALLBACK_URL));
    if (offlinePage) return offlinePage;

    if (isProdBuild) {
      const appShell = await matchPrecache('/index.html');
      if (appShell) return appShell;
    }

    return Response.error();
  }
);

// Static scripts, styles, and workers (production hashed bundles only — never Vite dev files)
if (isProdBuild) {
  registerRoute(
    ({ request, url }) =>
      !isViteDevPath(url) &&
      (request.destination === 'style' ||
        request.destination === 'script' ||
        request.destination === 'worker'),
    new StaleWhileRevalidate({
      cacheName: 'bir-static-assets-v1',
      plugins: [
        new CacheableResponsePlugin({ statuses: [200] }),
        new ExpirationPlugin({ maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 * 30 }),
      ],
    })
  );
}

// Public images and icons
registerRoute(
  ({ request, url }) => request.destination === 'image' && !url.pathname.startsWith('/uploads/'),
  new CacheFirst({
    cacheName: 'bir-images-v1',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 30 }),
    ],
  })
);

// Google Fonts
registerRoute(
  ({ url }) => /^https:\/\/fonts\.(googleapis|gstatic)\.com$/i.test(url.hostname),
  new CacheFirst({
    cacheName: 'bir-google-fonts-v1',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 }),
    ],
  })
);

// Global offline catch handler for document requests
setCatchHandler(async ({ request }) => {
  if (request.destination === 'document' || request.mode === 'navigate') {
    const offlineCache = await caches.open(OFFLINE_CACHE);
    const offlinePage =
      (isProdBuild ? await matchPrecache(OFFLINE_FALLBACK_URL) : undefined) ||
      (await offlineCache.match(OFFLINE_FALLBACK_URL)) ||
      (await caches.match(OFFLINE_FALLBACK_URL));
    if (offlinePage) return offlinePage;
  }
  return Response.error();
});
