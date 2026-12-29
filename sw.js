const APP_CACHE = 'second-brain-app-v11';
const SHARE_CACHE = 'second-brain-share-v1';
const BASE_PATH = '/second-brain-app/';
const SHARE_TARGET_PATH = '/second-brain-app/share-target';
const SHARE_DATA_KEY = '/second-brain-app/_share-cache/data.json';
const SHARE_IMAGE_KEY = '/second-brain-app/_share-cache/image';

const APP_SHELL_ASSETS = [
  BASE_PATH,
  `${BASE_PATH}index.html`,
  `${BASE_PATH}dashboard.html`,
  `${BASE_PATH}dashboard.js`,
  `${BASE_PATH}core-utils.js`,
  `${BASE_PATH}fts-search.js`,
  `${BASE_PATH}contact-actions.js`,
  `${BASE_PATH}share-calendar.js`,
  `${BASE_PATH}manifest.json`,
  `${BASE_PATH}app-icon.svg`,
  `${BASE_PATH}app-icon-192.png`,
  `${BASE_PATH}app-icon-512.png`
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_CACHE)
      .then((cache) => cache.addAll(APP_SHELL_ASSETS).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== APP_CACHE && key !== SHARE_CACHE)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Intercept Android Web Share Target POST requests
  if (
    request.method === 'POST' &&
    (url.pathname === SHARE_TARGET_PATH || url.pathname === `${SHARE_TARGET_PATH}/`)
  ) {
    event.respondWith(handleShareTarget(request));
    return;
  }

  // Only handle GET requests for same-origin app shell caching
  if (request.method !== 'GET' || url.origin !== self.location.origin) {
    return;
  }

  // Never intercept internal share cache URLs
  if (url.pathname.startsWith(`${BASE_PATH}_share-cache/`)) {
    return;
  }

  // Network-first with cache fallback for app shell
  event.respondWith(
    fetch(request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.ok && networkResponse.type === 'basic') {
          const clone = networkResponse.clone();
          caches.open(APP_CACHE).then((cache) => cache.put(request, clone)).catch(() => undefined);
        }
        return networkResponse;
      })
      .catch(() => caches.match(request).then((cached) => cached || caches.match(BASE_PATH)))
  );
});

async function handleShareTarget(request) {
  try {
    const formData = await request.formData();
    const title = (formData.get('title') || '').toString().trim();
    const text = (formData.get('text') || '').toString().trim();
    const sharedUrl = (formData.get('url') || '').toString().trim();

    // Find first uploaded image file (check named 'images' field first, then any image File entry)
    let imageFile = null;
    const namedFiles = formData.getAll('images');
    for (const item of namedFiles) {
      if (item && typeof item === 'object' && typeof item.arrayBuffer === 'function' && item.size > 0) {
        if (!item.type || item.type.startsWith('image/')) {
          imageFile = item;
          break;
        }
      }
    }
    if (!imageFile) {
      for (const [, value] of formData.entries()) {
        if (
          value &&
          typeof value === 'object' &&
          typeof value.arrayBuffer === 'function' &&
          value.size > 0 &&
          value.type &&
          value.type.startsWith('image/')
        ) {
          imageFile = value;
          break;
        }
      }
    }

    const cache = await caches.open(SHARE_CACHE);

    // Clear previous cached share payload to avoid stale leakage
    await Promise.all([
      cache.delete(SHARE_DATA_KEY),
      cache.delete(SHARE_IMAGE_KEY)
    ]);

    const payload = {
      title,
      text,
      url: sharedUrl,
      hasImage: Boolean(imageFile),
      imageName: imageFile ? (imageFile.name || 'shared-image.png') : '',
      imageType: imageFile ? (imageFile.type || 'image/png') : '',
      timestamp: Date.now()
    };

    await cache.put(
      SHARE_DATA_KEY,
      new Response(JSON.stringify(payload), {
        headers: { 'Content-Type': 'application/json; charset=utf-8' }
      })
    );

    if (imageFile) {
      const imageBuffer = await imageFile.arrayBuffer();
      await cache.put(
        SHARE_IMAGE_KEY,
        new Response(imageBuffer, {
          headers: {
            'Content-Type': imageFile.type || 'image/png',
            'X-File-Name': encodeURIComponent(imageFile.name || 'shared-image.png')
          }
        })
      );
    }
  } catch (err) {
    console.error('Share target handling error:', err);
  }

  return Response.redirect(`${BASE_PATH}?shared=1`, 303);
}
