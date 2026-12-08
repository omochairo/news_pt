import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const ORIGIN = 'https://app.example';

/** public/sw.js を最小の SW 環境で動かす。キャッシュは URL → 応答の Map（入れた順） */
function loadSw() {
    const listeners: Record<string, (e: unknown) => void> = {};
    const store = new Map<string, unknown>();
    const keyOf = (req: { url: string } | string) => (typeof req === 'string' ? req : req.url);
    const cache = {
        put: async (req: { url: string } | string, res: unknown) => { const url = keyOf(req); store.delete(url); store.set(url, res); },
        keys: async () => [...store.keys()].map(url => ({ url })),
        delete: async (req: { url: string }) => store.delete(req.url),
    };
    const caches = {
        open: async () => cache,
        match: async (req: { url: string } | string) => store.get(keyOf(req)),
    };
    const fetch = vi.fn(async () => ({ status: 200, clone: () => 'copy' }));
    const self = { addEventListener: (t: string, fn: (e: unknown) => void) => { listeners[t] = fn; }, location: { origin: ORIGIN } };
    vm.runInNewContext(readFileSync(join(__dirname, '../public/sw.js'), 'utf8'), { self, caches, fetch, URL, Response, console: { warn: vi.fn() } });

    /** SW が応答を引き受けたら true */
    async function request(url: string) {
        const pending: Promise<unknown>[] = [];
        let handled = false;
        let dispatching = true;
        listeners.fetch({
            request: { url, method: 'GET', mode: 'cors' },
            respondWith: (p: Promise<unknown>) => { handled = true; pending.push(p); },
            // 実物は、応答を返し終えた後に呼ぶと例外になる。ここでは、イベントの処理中だけ許す
            waitUntil: (p: Promise<unknown>) => {
                if (!dispatching) throw new Error('InvalidStateError');
                pending.push(p);
            },
        });
        dispatching = false;
        for (let i = 0; i < pending.length; i++) await pending[i];
        return handled;
    }
    /** ページの移動。SW が返した応答 */
    async function navigate(url: string) {
        let response: Promise<unknown> | undefined;
        listeners.fetch({ request: { url, method: 'GET', mode: 'navigate' }, respondWith: (p: Promise<unknown>) => { response = p; } });
        return response;
    }
    return { request, navigate, store, fetch };
}

describe('sw.js: fetch', () => {
    it('自分のサイトの静的ファイルだけをキャッシュする', async () => {
        const { request, store } = loadSw();
        expect(await request(`${ORIGIN}/_next/static/chunks/a.js`)).toBe(true);
        expect(await request(`${ORIGIN}/manifest.json`)).toBe(true);
        for (const url of [
            `${ORIGIN}/api/news`,
            `${ORIGIN}/markets?_rsc=abc`,
            'https://other.example/_next/static/a.js',
            'https://other.example/pixel.png',
        ]) expect(await request(url)).toBe(false);
        expect([...store.keys()]).toEqual([`${ORIGIN}/_next/static/chunks/a.js`, `${ORIGIN}/manifest.json`]);
    });

    it('オフラインでは、開いたことのあるページはキャッシュから（? 以降は問わない）、無ければオフラインの案内を返す', async () => {
        const { navigate, store, fetch } = loadSw();
        await navigate(`${ORIGIN}/?a=1`);
        await navigate(`${ORIGIN}/?b=2`);
        await Promise.resolve();
        expect([...store.keys()]).toEqual([`${ORIGIN}/`]);
        fetch.mockRejectedValue(new Error('offline'));
        expect(await navigate(`${ORIGIN}/?source=pwa`)).toBe('copy');
        const res = await navigate(`${ORIGIN}/markets`) as Response;
        expect(res.status).toBe(503);
        expect(await res.text()).toContain('オフラインのため');
        store.set(`${ORIGIN}/markets`, 'markets');
        expect(await navigate(`${ORIGIN}/markets`)).toBe('markets');
    });

    it('キャッシュがあれば先に返し、裏で取り直した応答に替える。取り直しに失敗しても残す', async () => {
        const { request, store, fetch } = loadSw();
        const url = `${ORIGIN}/manifest.json`;
        store.set(url, 'old');
        fetch.mockRejectedValueOnce(new Error('offline'));
        expect(await request(url)).toBe(true);
        expect(store.get(url)).toBe('old');
        await request(url);
        expect(store.get(url)).toBe('copy');
    });

    it('ビルドのファイルは 150 件までにし、古いものから捨てる（ほかの静的ファイルは残す）', async () => {
        const { request, store } = loadSw();
        await request(`${ORIGIN}/favicon.ico`);
        for (let i = 0; i < 153; i++) await request(`${ORIGIN}/_next/static/${i}.js`);
        expect(store.size).toBe(151);
        expect(store.has(`${ORIGIN}/favicon.ico`)).toBe(true);
        expect(store.has(`${ORIGIN}/_next/static/2.js`)).toBe(false);
        expect(store.has(`${ORIGIN}/_next/static/3.js`)).toBe(true);
    });
});
