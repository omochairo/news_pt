import type { LastFetch } from './quote-cache';

/** 期待する件数のこの割合を下回ったら異常（一部の銘柄だけ一時的に欠けるのは許す） */
export const MIN_QUOTE_RATIO = 0.8;
/** 媒体の 0 件がこれ以上続いたら、前回の記事を表示していても異常（一時的な失敗は許す） */
export const MAX_NEWS_EMPTY_MS = 30 * 60 * 1000;

/** RSS の最も新しい記事がこれより古ければ異常（年末年始や大型連休に更新が止まる媒体があるので長めに取る） */
export const MAX_FEED_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface HealthInput {
    world: { lastFetch: LastFetch | null; expected: number };
    h24: { lastFetch: LastFetch | null; expected: number };
    /**
     * 媒体ごとの件数。取得できず古いキャッシュを返したときは stale。
     * emptySince は 0 件が続いている媒体の、続き始めた時刻（その間は前回の記事を表示している）
     */
    news: { counts: Record<string, number>; stale: boolean; emptySince?: Record<string, string> } | null;
    /** ドメインや URL が無くなった RSS（同じ媒体の別の RSS が取れていると、件数には出ない） */
    deadFeeds?: { url: string; reason: string }[];
    /** RSS ごとの、最も新しい記事の配信日時（更新が止まっていても、件数には出ない） */
    feedNewest?: { url: string; newest: string }[];
    /** 公式ページから取れなかった中央銀行の日程（画面は手動の予定表か前回の日程で埋まる） */
    calendarFailed?: string[];
    /** Yahoo 以外から取る銘柄のうち、値が無いもの（1 銘柄だけなので、件数の割合には出ない） */
    missingQuotes?: string[];
    /** 詳細チャートを取れなかった銘柄（画面は前回の推移で埋まることがある） */
    historyFailed?: string[];
}

export interface HealthReport {
    ok: boolean;
    problems: string[];
}

function checkQuotes(name: string, { lastFetch, expected }: HealthInput['world']): string[] {
    if (!lastFetch) return [`${name}: 一度も取得していない`];
    const min = Math.ceil(expected * MIN_QUOTE_RATIO);
    return lastFetch.count < min ? [`${name}: 直近の取得が ${lastFetch.count}/${expected} 件（${min} 件未満）`] : [];
}

/** 相場は直近に外部から取れた件数、ニュースは媒体ごとに 1 件以上あるかで判定する */
export function evaluateHealth(input: HealthInput, now = Date.now()): HealthReport {
    const problems = [
        ...checkQuotes('world-markets', input.world),
        ...checkQuotes('world-markets/24h', input.h24),
    ];
    if (!input.news) {
        problems.push('news: 取得できない');
    } else {
        if (input.news.stale) problems.push('news: 取得に失敗し、古いキャッシュを返している');
        for (const [source, count] of Object.entries(input.news.counts)) {
            if (count === 0) problems.push(`news/${source}: 0 件`);
        }
        for (const [source, since] of Object.entries(input.news.emptySince ?? {})) {
            const minutes = Math.floor((now - Date.parse(since)) / 60_000);
            if (input.news.counts[source] > 0 && minutes * 60_000 >= MAX_NEWS_EMPTY_MS) {
                problems.push(`news/${source}: ${minutes} 分取れていない（前回の記事を表示中）`);
            }
        }
    }
    for (const { url, reason } of input.deadFeeds ?? []) problems.push(`feed ${url}: ${reason}`);
    for (const { url, newest } of input.feedNewest ?? []) {
        const age = now - Date.parse(newest);
        if (age >= MAX_FEED_AGE_MS) problems.push(`feed ${url}: 最新の記事が ${Math.floor(age / 86_400_000)} 日前`);
    }
    for (const source of input.calendarFailed ?? []) problems.push(`calendar/${source}: 公式ページから取れない`);
    for (const symbol of input.missingQuotes ?? []) problems.push(`world-markets ${symbol}: 値が無い`);
    for (const symbol of input.historyFailed ?? []) problems.push(`world-markets/history ${symbol}: 取れない`);
    return { ok: problems.length === 0, problems };
}
