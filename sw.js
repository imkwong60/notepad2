/* J.Law Notepad Service Worker v3 — 單檔版：離線秒開
 * - 本站檔案：先回快取（秒開），背景更新（下次開才是新版）
 * - Supabase SDK（CDN，版本已釘死）：預先快取＋快取優先，離線／弱網也不會卡住
 * - Supabase API / Storage 等其他網域：直連網路，不經 SW
 */
const VERSION = 'v3.0.0';
const CACHE = 'jl-notepad-' + VERSION;

/* 本站：存在才會被快取，缺的檔案略過（不影響安裝） */
const ASSETS = ['./', './index.html', './Notepad_ONLINE.html', './manifest.webmanifest'];

/* 第三方 CDN：版本號已釘死，可以安心快取優先 */
const CDN_HOSTS = ['cdn.jsdelivr.net', 'unpkg.com', 'cdnjs.cloudflare.com'];
const CDN_ASSETS = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js',
  'https://unpkg.com/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js'
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.all([
      ...ASSETS.map((u) => c.add(u).catch(() => {})),
      /* CDN 用 no-cors 取回（與 <script> 載入方式相同），存成 opaque 回應即可 */
      ...CDN_ASSETS.map((u) => fetch(u, { mode: 'no-cors' }).then((r) => c.put(u, r)).catch(() => {}))
    ]);
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith('jl-notepad-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const cacheable = (res) => res && (res.ok || res.type === 'opaque') && res.status !== 206;

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const isCdn = CDN_HOSTS.includes(url.hostname);
  if (!sameOrigin && !isCdn) return;                       // Supabase / OCR API 等：直連網路

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: sameOrigin });

    /* CDN（版本已釘死）：有快取就直接用，不再連網 */
    if (isCdn && cached) return cached;

    const refresh = fetch(req).then((res) => {
      if (cacheable(res)) cache.put(req, res.clone()).catch(() => {});
      return res;
    });

    if (cached) {                                          // 本站檔案：先回快取，背景更新
      e.waitUntil(refresh.catch(() => {}));                // 讓背景更新不會被瀏覽器中途砍掉
      return cached;
    }
    try { return await refresh; }
    catch (_) {
      if (req.mode === 'navigate') {
        return (await cache.match('./index.html')) || (await cache.match('./Notepad_ONLINE.html')) || (await cache.match('./')) || Response.error();
      }
      return Response.error();
    }
  })());
});
