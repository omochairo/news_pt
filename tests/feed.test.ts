import { describe, expect, it } from 'vitest';
import { collectBySources, compareByDateDesc, countByCategory, filterItems } from '../lib/feed';
import { formatNewsTime } from '../lib/news-time';
import { toIsoDate } from '../lib/parser';
import type { NewsItem } from '../lib/parser';

const item = (title: string, isoDate?: string, source: NewsItem['source'] = 'Nikkei'): NewsItem => ({
    title, url: `https://example.com/${encodeURIComponent(title)}`, source, isoDate,
});

describe('配信日時', () => {
    it('toIsoDate: 読めない日付は取得時刻で埋めない', () => {
        expect(toIsoDate(undefined)).toBeUndefined();
        expect(toIsoDate('not a date')).toBeUndefined();
        expect(toIsoDate('Mon, 28 Sep 2026 10:30:00 +0900')).toBe('2026-09-28T01:30:00.000Z');
    });

    it('formatNewsTime: JST の当日は HH:MM、別の日は月日つき、分からなければ空', () => {
        const now = new Date('2026-09-28T03:00:00Z'); // JST 12:00
        expect(formatNewsTime('2026-09-28T01:30:00Z', now)).toBe('10:30');
        expect(formatNewsTime('2026-09-27T01:30:00Z', now)).toBe('9/27 10:30');
        // UTC では前日でも、JST で同じ日なら当日
        expect(formatNewsTime('2026-09-27T15:05:00Z', now)).toBe('00:05');
        // 開いたまま日付が変わったら、同じ記事に月日が付く
        expect(formatNewsTime('2026-09-28T01:30:00Z', new Date('2026-09-28T15:00:00Z'))).toBe('9/28 10:30');
        expect(formatNewsTime(undefined, now)).toBe('');
        expect(formatNewsTime('x', now)).toBe('');
    });
});

describe('filterItems', () => {
    it('検索（大文字小文字を問わない）・カテゴリ・既読で絞り、元の配列は変えない', () => {
        const items = [item('Bitcoinが反発'), item('円安が進行'), item('週末の天気')];
        const base = { search: '', category: 'all' as const, hiddenUrls: null };
        expect(filterItems(items, { ...base, search: 'bitcoin' })).toEqual([items[0]]);
        expect(filterItems(items, { ...base, category: 'fx' })).toEqual([items[1]]);
        expect(filterItems(items, { ...base, hiddenUrls: new Set([items[0].url]) })).toEqual([items[1], items[2]]);
        expect(filterItems(items, base)).toEqual(items);
        expect(items).toHaveLength(3);
    });
});

describe('compareByDateDesc', () => {
    it('新しい順で、日時不明は末尾', () => {
        const sorted = [item('a', '2026-09-27T00:00:00Z'), item('b'), item('c', '2026-09-28T00:00:00Z')].sort(compareByDateDesc);
        expect(sorted.map(i => i.title)).toEqual(['c', 'a', 'b']);
    });
});

describe('collectBySources / countByCategory', () => {
    const data = { nikkei: [item('日経の記事です')], crypto: [item('ビットコインが反発', undefined, 'Crypto')] };

    it('選んだ媒体だけ集める', () => {
        expect(collectBySources(data, new Set(['Crypto'])).map(i => i.source)).toEqual(['Crypto']);
        expect(collectBySources(null, new Set(['Crypto']))).toEqual([]);
    });

    it('カテゴリ件数を数える', () => {
        const counts = countByCategory(collectBySources(data, new Set(['Nikkei', 'Crypto'])));
        expect(counts.all).toBe(2);
        expect(counts.crypto).toBe(1);
    });
});
