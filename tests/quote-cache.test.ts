import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQuoteCache } from '../lib/quote-cache';

afterEach(() => { vi.useRealTimers(); });

describe('createQuoteCache', () => {
    it('取れなくなった銘柄は前回値を残すが、24 時間で消す', async () => {
        vi.useFakeTimers({ now: new Date('2026-10-01T00:00:00Z'), toFake: ['Date'] });
        let symbols = ['A', 'B'];
        const cache = createQuoteCache(async () => symbols.map(symbol => ({ symbol })), 'test');
        const keys = async () => Object.keys((await cache.get())!.quotes);
        expect(await keys()).toEqual(['A', 'B']);
        symbols = ['A'];
        vi.setSystemTime(new Date('2026-10-01T23:59:00Z'));
        expect(await keys()).toEqual(['A', 'B']);
        vi.setSystemTime(new Date('2026-10-02T00:01:00Z'));
        expect(await keys()).toEqual(['A']);
    });
});
