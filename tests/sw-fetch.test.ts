import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const ORIGIN = 'https://app.example';

/** public/sw.js を最小の SW 環境で動かす。キャッシュは URL → 応答の Map（入れた順） */
function loadSw() {
    const listeners: Record<string, (e: unknown) => void> = {};
    const store = new Map<string, unknown>();
    const cache = {
        put: async (req: { url: string }, res: unknown) => { store.delete(req.url); store.set(req.url, res); },
        keys: async () => [...store.keys()].map(url => ({ url })),
        delete: async (req: { url: string }) => store.delete(req.url),
    };
    const caches = { open: async () => cache, match: async (req: { url: string }) => store.get(req.url) };
    const fetch = vi.fn(async () => ({ status: 200, clone: () => 'copy' }));
    const self = { addEventListener: (t: string, fn: (e: unknown) => void) => { listeners[t] = fn; }, location: { origin: ORIGIN } };
    vm.runInNewContext(readFileSync(join(__dirname, '../public/sw.js'), 'utf8'), { self, caches, fetch, URL, console });

    /** SW が応答を引き受けたら true */
    async function request(url: string) {
        const pending: Promise<unknown>[] = [];
        let handled = false;
        listeners.fetch({
            request: { url, method: 'GET', mode: 'cors' },
            respondWith: (p: Promise<unknown>) => { handled = true; pending.push(p); },
            waitUntil: (p: Promise<unknown>) => pending.push(p),
        });
        for (let i = 0; i < pending.length; i++) await pending[i];
        return handled;
    }
    return { request, store };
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
