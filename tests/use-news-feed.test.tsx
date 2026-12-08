// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNewsFeed } from '../lib/use-news-feed';

const body = (time: string, feeds: Record<string, string[]>) => new Response(JSON.stringify({
    ...Object.fromEntries(Object.entries(feeds).map(([key, titles]) => [key, titles.map(title => ({ title, url: `https://example.com/${title}`, source: 'Nikkei' }))])),
    updatedAt: `2026-10-01T${time}:00.000Z`,
}));

let pending: { url: string; init?: RequestInit; resolve: (r: Response) => void }[];
const answer = (i: number, res: Response) => act(async () => { pending[i].resolve(res); });

beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-10-01T03:00:00Z'), toFake: ['Date'] });
    localStorage.clear();
    pending = [];
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => new Promise<Response>(resolve => pending.push({ url, init, resolve }))));
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

const titles = (items?: { title: string }[]) => items?.map(i => i.title);

describe('useNewsFeed', () => {
    it('自動の取得は、ブラウザに残った応答をそのまま使わない', () => {
        renderHook(() => useNewsFeed());
        expect(pending[0]).toMatchObject({ url: '/api/news', init: { cache: 'no-cache' } });
    });

    it('遅れて届いた古い応答で、新しい一覧を上書きしない。更新中の表示は最後の取得に合わせる', async () => {
        const { result } = renderHook(() => useNewsFeed());
        act(() => { result.current.reload(true); });
        await answer(0, body('02:50', { nikkei: ['古い'] }));
        expect(titles(result.current.data?.nikkei)).toEqual(['古い']);
        expect(result.current.loading).toBe(true);
        act(() => { result.current.reload(); });
        await answer(2, body('02:59', { nikkei: ['新しい'] }));
        expect(result.current.loading).toBe(false);
        await answer(1, body('02:55', { nikkei: ['途中'] }));
        expect(titles(result.current.data?.nikkei)).toEqual(['新しい']);
        expect(result.current.data?.updatedAt).toBe('2026-10-01T02:59:00.000Z');
    });

    it('0 件で届いた媒体は表示中の記事を残し、24 時間届かなければ消す', async () => {
        const { result } = renderHook(() => useNewsFeed());
        await answer(0, body('03:00', { nikkei: ['日経'], cnn: ['CNN'] }));
        act(() => { result.current.reload(); });
        await answer(1, body('03:05', { nikkei: ['日経2'], cnn: [] }));
        expect(titles(result.current.data?.nikkei)).toEqual(['日経2']);
        expect(titles(result.current.data?.cnn)).toEqual(['CNN']);

        vi.setSystemTime(new Date('2026-10-02T03:00:01Z'));
        act(() => { result.current.reload(); });
        await answer(2, new Response(JSON.stringify({ nikkei: [], cnn: [], updatedAt: '2026-10-02T03:00:00.000Z' })));
        expect(result.current.data?.cnn).toEqual([]);
    });

    it('失敗したら error にして記事は残し、次に取れたら戻す', async () => {
        const { result } = renderHook(() => useNewsFeed());
        await answer(0, body('03:00', { nikkei: ['日経'] }));
        act(() => { result.current.reload(); });
        await answer(1, new Response('', { status: 503 }));
        expect(result.current.error).toBe(true);
        expect(titles(result.current.data?.nikkei)).toEqual(['日経']);
        act(() => { result.current.reload(); });
        await answer(2, body('03:05', { nikkei: ['日経2'] }));
        expect(result.current.error).toBe(false);
    });

    it('最後の取得が失敗した後に、捨てる古い応答が届いても失敗の表示を消さない', async () => {
        const { result } = renderHook(() => useNewsFeed());
        await answer(0, body('03:00', { nikkei: ['日経'] }));
        act(() => { result.current.reload(); });
        act(() => { result.current.reload(true); });
        await answer(2, new Response('', { status: 503 }));
        await answer(1, body('02:55', { nikkei: ['古い'] }));
        expect(titles(result.current.data?.nikkei)).toEqual(['日経']);
        expect(result.current.error).toBe(true);

        // 最後の取得が成功していれば、中身が古くて捨てても失敗の表示は消す
        act(() => { result.current.reload(); });
        await answer(3, body('02:55', { nikkei: ['古い'] }));
        expect(titles(result.current.data?.nikkei)).toEqual(['日経']);
        expect(result.current.error).toBe(false);
    });
});
