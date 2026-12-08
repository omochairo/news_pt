import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewsItem } from '../lib/parser';

const fetchers = {
    fetchNikkeiNews: vi.fn(),
    fetchMinkabuFXNews: vi.fn(),
    fetchBloombergNews: vi.fn(),
    fetchReutersNews: vi.fn(),
    fetchCNNNews: vi.fn(),
    fetchCryptoNews: vi.fn(),
    fetchBOJNews: vi.fn(),
    fetchKabutanNews: vi.fn(),
    fetchTradersWebNews: vi.fn(),
    fetchZaiFXNews: vi.fn(),
    fetchToyoKeizaiNews: vi.fn(),
    fetchDiamondNews: vi.fn(),
};
vi.mock('../lib/parser', () => fetchers);

const item = (url: string): NewsItem => ({ title: url, url, source: 'Reuters' });
type Route = { GET: (req: Request) => Promise<Response> };

async function loadRoute(): Promise<Route> {
    vi.resetModules();
    return import('../app/api/news/route');
}
const req = (q = '') => new Request(`http://localhost/api/news${q}`);

beforeEach(() => {
    Object.values(fetchers).forEach(f => f.mockReset().mockResolvedValue([item('x')]));
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
});

describe('/api/news', () => {
    it('12 媒体を取り、5 分はキャッシュ（X-Cache: HIT）を返す', async () => {
        const { GET } = await loadRoute();
        const first = await GET(req());
        expect(first.headers.get('X-Cache')).toBe('MISS');
        const body = await first.json();
        expect(Object.keys(body).sort()).toEqual([
            'bloomberg', 'boj', 'cnn', 'crypto', 'diamond', 'kabutan', 'minkabu', 'nikkei', 'reuters', 'toyokeizai', 'traders', 'updatedAt', 'zai',
        ]);
        expect(Object.values(fetchers).every(f => f.mock.calls.length === 1)).toBe(true);
        const second = await GET(req());
        expect(second.headers.get('X-Cache')).toBe('HIT');
        expect(fetchers.fetchNikkeiNews).toHaveBeenCalledTimes(1);
    });

    it('1 媒体が失敗しても、その媒体を空にして残りを返す', async () => {
        fetchers.fetchCNNNews.mockRejectedValue(new Error('down'));
        const { GET } = await loadRoute();
        const body = await (await GET(req())).json();
        expect(body.cnn).toEqual([]);
        expect(body.reuters).toHaveLength(1);
    });

    it('0 件になった媒体は前回の記事を残し、0 件が続き始めた時刻を記録する', async () => {
        vi.useFakeTimers({ now: new Date('2026-10-01T00:00:00Z'), toFake: ['Date'] });
        fetchers.fetchCNNNews.mockResolvedValue([item('cnn-1')]);
        const { GET } = await loadRoute();
        const { getNewsEmptySince } = await import('../lib/news-cache');
        await GET(req());

        // 1 回目の失敗（例外）と 2 回目の失敗（空配列）。前回の記事を残し、時刻は最初の失敗のまま
        fetchers.fetchCNNNews.mockRejectedValue(new Error('down'));
        vi.setSystemTime(new Date('2026-10-01T00:06:00Z'));
        expect((await (await GET(req())).json()).cnn).toEqual([item('cnn-1')]);
        fetchers.fetchCNNNews.mockResolvedValue([]);
        vi.setSystemTime(new Date('2026-10-01T00:12:00Z'));
        expect((await (await GET(req())).json()).cnn).toEqual([item('cnn-1')]);
        expect(getNewsEmptySince()).toEqual({ cnn: '2026-10-01T00:06:00.000Z' });

        // 取れたら新しい記事に替わり、記録も消える
        fetchers.fetchCNNNews.mockResolvedValue([item('cnn-2')]);
        vi.setSystemTime(new Date('2026-10-01T00:18:00Z'));
        expect((await (await GET(req())).json()).cnn).toEqual([item('cnn-2')]);
        expect(getNewsEmptySince()).toEqual({});
    });

    it('0 件が 24 時間続いた媒体は、前回の記事を出すのをやめる', async () => {
        vi.useFakeTimers({ now: new Date('2026-10-01T00:00:00Z'), toFake: ['Date'] });
        const { GET } = await loadRoute();
        await GET(req());
        fetchers.fetchCNNNews.mockResolvedValue([]);
        for (const [at, count] of [['2026-10-01T01:00:00Z', 1], ['2026-10-02T00:59:00Z', 1], ['2026-10-02T01:05:00Z', 0]] as const) {
            vi.setSystemTime(new Date(at));
            expect((await (await GET(req())).json()).cnn).toHaveLength(count);
        }
    });

    it('全媒体が 0 件なら、CDN に置かない失敗を返し、1 分は取りに行かない', async () => {
        vi.useFakeTimers({ now: new Date('2026-10-01T00:00:00Z'), toFake: ['Date'] });
        Object.values(fetchers).forEach(f => f.mockResolvedValue([]));
        const { GET } = await loadRoute();
        const res = await GET(req());
        expect(res.status).toBe(503);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        vi.setSystemTime(new Date('2026-10-01T00:00:50Z'));
        await GET(req());
        expect(fetchers.fetchNikkeiNews).toHaveBeenCalledTimes(1);

        fetchers.fetchNikkeiNews.mockResolvedValue([item('a')]);
        vi.setSystemTime(new Date('2026-10-01T00:01:01Z'));
        expect((await GET(req())).status).toBe(200);
    });

    it('起動直後に欠けた媒体があれば 1 分で取り直し、5 分たっても取れなければ通常の間隔に戻す', async () => {
        vi.useFakeTimers({ now: new Date('2026-10-01T00:00:00Z'), toFake: ['Date'] });
        fetchers.fetchCNNNews.mockResolvedValue([]);
        const { GET } = await loadRoute();
        expect((await GET(req())).headers.get('Cache-Control')).toBe('public, max-age=0, s-maxage=60');
        vi.setSystemTime(new Date('2026-10-01T00:01:01Z'));
        const retried = await GET(req());
        expect(retried.headers.get('X-Cache')).toBe('MISS');

        vi.setSystemTime(new Date('2026-10-01T00:05:01Z'));
        expect((await GET(req())).headers.get('Cache-Control')).toContain('s-maxage=300');
        vi.setSystemTime(new Date('2026-10-01T00:07:00Z'));
        expect((await GET(req())).headers.get('X-Cache')).toBe('HIT');
    });

    it('正常でも 0 件になる媒体（東洋経済）と、前回の記事で埋めた媒体では、間隔を縮めない', async () => {
        vi.useFakeTimers({ now: new Date('2026-10-01T00:00:00Z'), toFake: ['Date'] });
        fetchers.fetchToyoKeizaiNews.mockResolvedValue([]);
        const { GET } = await loadRoute();
        expect((await GET(req())).headers.get('Cache-Control')).toContain('s-maxage=300');
        fetchers.fetchCNNNews.mockResolvedValue([]);
        vi.setSystemTime(new Date('2026-10-01T00:06:00Z'));
        expect((await GET(req())).headers.get('Cache-Control')).toContain('s-maxage=300');
    });

    it('?refresh=true の応答は CDN に置かない', async () => {
        const { GET } = await loadRoute();
        const cached = await GET(req());
        expect(cached.headers.get('Cache-Control')).toContain('s-maxage=300');
        // これが無いと、CDN は ?refresh=true にも保存済みの応答を返す
        expect(cached.headers.get('Netlify-Vary')).toBe('query=refresh');
        const refreshed = await GET(req('?refresh=true'));
        expect(refreshed.headers.get('Cache-Control')).toBe('no-store');
        expect(refreshed.headers.get('Netlify-Vary')).toBe('query=refresh');
    });

    it('?refresh=true はキャッシュが 1 分より古いときだけ取り直す', async () => {
        vi.useFakeTimers({ now: new Date('2026-10-01T00:00:00Z'), toFake: ['Date'] });
        const { GET } = await loadRoute();
        await GET(req());
        await GET(req('?refresh=true'));
        expect(fetchers.fetchNikkeiNews).toHaveBeenCalledTimes(1);
        vi.setSystemTime(new Date('2026-10-01T00:01:30Z'));
        const res = await GET(req('?refresh=true'));
        expect(res.headers.get('X-Cache')).toBe('MISS');
        expect(fetchers.fetchNikkeiNews).toHaveBeenCalledTimes(2);
    });

    it('取得そのものが例外になったら、古いキャッシュか 500', async () => {
        vi.useFakeTimers({ now: new Date('2026-10-01T00:00:00Z'), toFake: ['Date'] });
        // Promise.allSettled の外で落ちる場合（同期的に例外）を再現する
        fetchers.fetchNikkeiNews.mockImplementation(() => { throw new Error('sync'); });
        const { GET } = await loadRoute();
        expect((await GET(req())).status).toBe(500);

        fetchers.fetchNikkeiNews.mockResolvedValue([item('a')]);
        await GET(req());
        vi.setSystemTime(new Date('2026-10-01T00:06:00Z'));
        fetchers.fetchNikkeiNews.mockImplementation(() => { throw new Error('sync'); });
        const stale = await GET(req());
        expect(stale.status).toBe(200);
        expect(stale.headers.get('X-Cache')).toBe('STALE-FALLBACK');
        expect((await stale.json()).nikkei).toEqual([item('a')]);
    });
});
