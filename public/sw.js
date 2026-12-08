const CACHE_NAME = 'vantage-point-v3';
// ビルドごとに名前が変わるファイル。デプロイのたびに増え続けないよう、古いものから捨てる
const BUILD_ASSET_PREFIX = '/_next/static/';
const MAX_BUILD_ASSETS = 150;
const STATIC_ASSETS = [
    '/',
    '/favicon.ico',
    '/manifest.json'
];

// Service Worker のインストール時
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => {
            // 事前キャッシュはあくまで補助。デプロイ中の 5xx などで 1 件でも取れないと addAll 全体が
            // reject して SW が入らなくなるので、失敗してもインストールは続ける
            return cache.addAll(STATIC_ASSETS).catch((err) => console.warn('SW precache failed:', err));
        })
    );
    self.skipWaiting();
});

// Service Worker のアクティベート時
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) => {
            return Promise.all(
                keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
            );
        })
    );
    self.clients.claim();
});

// キャッシュしてよい静的ファイルか。API・画面遷移用のデータ（?_rsc=）・ほかのサイトのファイルは対象外
function isStaticAsset(url) {
    if (url.origin !== self.location.origin) return false;
    return url.pathname.startsWith(BUILD_ASSET_PREFIX) || /^\/[^/]+\.(ico|png|svg|json)$/.test(url.pathname);
}

// オフラインで、開いたことのないページを開いたとき。別のページの HTML を返すと、URL と中身が食い違う
function offlinePage() {
    const html = `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>オフライン | Vantage Point</title>
<style>
body { margin: 0; min-height: 100vh; display: grid; place-content: center; gap: 16px; padding: 24px; text-align: center; background: #0a0e14; color: #e5e7eb; font-family: sans-serif; }
a { color: #60a5fa; }
</style>
</head>
<body>
<p>オフラインのため、このページを表示できません。</p>
<p><a href="">もう一度読み込む</a>　<a href="/">ニュース画面へ</a></p>
</body>
</html>`;
    return new Response(html, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

async function putAndTrim(request, response) {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(request, response);
    const builds = (await cache.keys()).filter((r) => new URL(r.url).pathname.startsWith(BUILD_ASSET_PREFIX));
    // keys() は入れた順
    await Promise.all(builds.slice(0, Math.max(0, builds.length - MAX_BUILD_ASSETS)).map((r) => cache.delete(r)));
}

// リクエストのフェッチ
self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;

    // API リクエストはネットワークを優先
    if (event.request.url.includes('/api/')) {
        return;
    }

    // ページ本体 (HTML) はネットワーク優先・オフライン時だけキャッシュ。
    // キャッシュを先に返すと、デプロイ後も古い HTML が古い JS チャンクを参照し続けて
    // 更新が反映されない・チャンク読み込みに失敗する。
    if (event.request.mode === 'navigate') {
        // ? 以降が違っても同じページなので、1 つにまとめて持つ
        const { origin, pathname } = new URL(event.request.url);
        const page = origin + pathname;
        event.respondWith(
            fetch(event.request).then((networkResponse) => {
                if (networkResponse && networkResponse.status === 200) {
                    const cacheCopy = networkResponse.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(page, cacheCopy));
                }
                return networkResponse;
            }).catch(() => caches.match(page).then((cached) => cached || offlinePage()))
        );
        return;
    }

    // 静的ファイルは Stale-while-revalidate。それ以外はブラウザに任せる
    if (!isStaticAsset(new URL(event.request.url))) return;

    const network = fetch(event.request);
    // waitUntil は、キャッシュを返し終える前（ここ）で呼ぶ。後から呼ぶと InvalidStateError になる
    event.waitUntil(
        network.then((response) => (response.status === 200 ? putAndTrim(event.request, response.clone()) : undefined))
            .catch((err) => console.warn('SW cache update failed:', err))
    );
    event.respondWith(caches.match(event.request).then((cached) => cached || network));
});

// 変動通知（components/MoveAlerts.tsx）を押したら、開いているタブを前に出す。無ければ開く
self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const url = (event.notification.data && event.notification.data.url) || '/';
    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
            const target = new URL(url, self.location.origin).href;
            const existing = windows.find((w) => w.url === target) || windows[0];
            if (existing) {
                return existing.focus().then((w) => (w && w.url !== target && 'navigate' in w ? w.navigate(target) : w));
            }
            return self.clients.openWindow(target);
        })
    );
});
