import type { NewsItem, NewsSource } from './parser';
import { SOURCES, type NewsKey } from './sources';
import type { NewsCategory } from './categorizer';
import { getArticleMeta } from './article-meta';
import { normalizeText } from './text';

/** /api/news のレスポンス（媒体ごとの記事配列） */
export type FeedData = Partial<Record<NewsKey, NewsItem[]>>;

/**
 * 届いた記事で置き換える。ただし 0 件で届いた媒体は、keep に入っていれば表示中の記事を残す
 * （サーバーが起動直後で、一時的に取れなかった媒体が画面から消えないように）
 */
export function mergeFeed<T extends FeedData>(prev: T | null, next: T, keep: ReadonlySet<NewsKey>): T {
    if (!prev) return next;
    const merged = { ...next };
    for (const { key } of SOURCES) {
        if (!next[key]?.length && prev[key]?.length && keep.has(key)) merged[key] = prev[key];
    }
    return merged;
}

/** 選択中の媒体の記事をまとめて返す */
export function collectBySources(data: FeedData | null, sources: Set<NewsSource>): NewsItem[] {
    if (!data) return [];
    const items: NewsItem[] = [];
    for (const { source, key } of SOURCES) {
        if (sources.has(source)) items.push(...(data[key] || []));
    }
    return items;
}

const DUPLICATE_WINDOW_MS = 12 * 60 * 60 * 1000;

/**
 * 同じ見出しの記事が別の媒体からも来ていたら、先にある方だけを残す（みんかぶと株探など）。
 * 毎日同じ見出しの定型記事を消さないよう、配信が 12 時間以内のものに限る。
 * 選択中の媒体を集めた後にかける（先に除くと、残した方の媒体を外したときに記事が消える）
 */
export function dropCrossSourceDuplicates(items: NewsItem[]): NewsItem[] {
    const kept = new Map<string, NewsItem[]>();
    return items.filter(item => {
        const key = normalizeText(item.title).replace(/\s+/g, '').toLowerCase();
        const same = kept.get(key);
        if (!same) {
            kept.set(key, [item]);
            return true;
        }
        // 配信日時の無い記事は、差が NaN か無限大になり、同じ記事とはみなさない
        if (same.some(k => k.source !== item.source && Math.abs(toEpoch(k) - toEpoch(item)) <= DUPLICATE_WINDOW_MS)) return false;
        same.push(item);
        return true;
    });
}

function toEpoch(item: NewsItem): number {
    const t = item.isoDate ? new Date(item.isoDate).getTime() : NaN;
    return Number.isNaN(t) ? -Infinity : t;
}

/** 新しい順。配信日時が分からない記事は末尾に回す */
export function compareByDateDesc(a: NewsItem, b: NewsItem): number {
    const ta = toEpoch(a);
    const tb = toEpoch(b);
    if (ta === tb) return 0;
    return tb > ta ? 1 : -1;
}

const searchable = (text: string) => normalizeText(text).toLowerCase();

/** 検索語（空白で区切ると、すべてを含む記事）・カテゴリ・既読で絞り込む（元の配列は変えない） */
export function filterItems(
    items: NewsItem[],
    { search, category, hiddenUrls }: { search: string; category: NewsCategory; hiddenUrls: ReadonlySet<string> | null },
): NewsItem[] {
    const words = searchable(search).split(/\s+/).filter(Boolean);
    const matches = (title: string) => words.every(word => title.includes(word));
    return items.filter(item =>
        (words.length === 0 || matches(searchable(item.title)))
        && (category === 'all' || getArticleMeta(item).category === category)
        && !hiddenUrls?.has(item.url));
}

/** カテゴリタブに出す件数 */
export function countByCategory(items: NewsItem[]): Record<NewsCategory, number> {
    const counts: Record<NewsCategory, number> = {
        all: items.length, fx: 0, stocks: 0, bonds: 0, commodities: 0, crypto: 0, economy: 0,
    };
    for (const item of items) {
        const cat = getArticleMeta(item).category;
        if (cat !== 'all') counts[cat]++;
    }
    return counts;
}
