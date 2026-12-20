/* 红利低波监测 · Service Worker
 * 只缓存页面外壳：联网时始终优先取最新静态文件，离线时仍能打开应用。
 * 行情 API 与腾讯直连接口永不写入缓存，避免展示过时价格。
 */

const SHELL_CACHE = 'hlm-shell-v1.0.0';
const SHELL_FILES = [
  './',
  './index.html',
  './styles.css',
  './client-data.js',
  './app.js',
  './pwa.js',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
  './icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_FILES))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith('hlm-shell-') && key !== SHELL_CACHE)
          .map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

async function offlineFallback(request) {
  if (request.mode === 'navigate') {
    const cached = await caches.match('./index.html');
    if (cached) return cached;
    return new Response(
      '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>暂时离线</title><body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#f2eee4;color:#1c302b;font-family:system-ui,sans-serif"><div style="text-align:center;padding:24px"><h1 style="font-size:20px">暂时无法联网</h1><p style="color:#74817a">请检查网络连接后重试，行情不会被缓存为旧数据。</p></div></body></html>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    );
  }
  return new Response('Offline', {
    status: 503,
    statusText: 'Offline',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // 只处理本站页面外壳；腾讯行情、后端 API 等一律绕过 Service Worker 缓存。
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return;

  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response && response.ok && response.type === 'basic') {
        try {
          const cache = await caches.open(SHELL_CACHE);
          await cache.put(request, response.clone());
        } catch (_) {
          // 缓存写入失败不影响当前网络响应
        }
      }
      return response;
    } catch (_) {
      const direct = await caches.match(request);
      if (direct) return direct;
      return offlineFallback(request);
    }
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = windows.find((client) => new URL(client.url).origin === self.location.origin);
    if (existing) {
      await existing.focus();
      return;
    }
    await self.clients.openWindow(new URL('./', self.registration.scope).href);
  })());
});
