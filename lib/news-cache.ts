import {
    fetchBloombergNews,
    fetchReutersNews,
    fetchCNNNews,
    fetchNikkeiNews,
    fetchMinkabuFXNews,
    fetchCryptoNews,
    fetchBOJNews,
    fetchKabutanNews,
    fetchTradersWebNews,
    fetchZaiFXNews,
    fetchToyoKeizaiNews,
    fetchDiamondNews,
    NewsItem,
} from './parser';
import { SOURCES, UNMONITORED_SOURCES, type NewsKey } from './sources';

/** /api/news と /api/health が共有するニュースの取得とキャッシュ */

export type NewsData = Record<NewsKey, NewsItem[]> & { updatedAt: string };

export const NEWS_SOURCES: readonly NewsKey[] = SOURCES.map(s => s.key);

const FETCHERS: Record<NewsKey, () => Promise<NewsItem[]>> = {
    nikkei: fetchNikkeiNews,
    minkabu: fetchMinkabuFXNews,
    crypto: fetchCryptoNews,
    bloomberg: fetchBloombergNews,
    reuters: fetchReutersNews,
    cnn: fetchCNNNews,
    boj: fetchBOJNews,
    kabutan: fetchKabutanNews,
    traders: fetchTradersWebNews,
    zai: fetchZaiFXNews,
    toyokeizai: fetchToyoKeizaiNews,
    diamond: fetchDiamondNews,
};

// メモリ内キャッシュ (サーバーが起動している間保持)
let memoryCache: { data: NewsData; timestamp: number; retrySoon: boolean } | null = null;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5分間キャッシュ
// 起動直後に取れず、前回の記事でも埋められない媒体があるときは、早めに取り直す。
// 止まったままの媒体のために外部へ 5 倍取りに行き続けないよう、0 件になってから RETRY_SOON_FOR_MS の間だけ
const RETRY_TTL_MS = 60 * 1000;
const RETRY_SOON_FOR_MS = 5 * 60 * 1000;
// ?refresh=true は誰でも付けられるので、キャッシュがこれより新しい間は無視する（外部への連打で BAN されないように）
const MIN_REFRESH_INTERVAL_MS = 60 * 1000;
// 同時に来たリクエストが、それぞれ外部へ取りに行かないようにする
let inflight: Promise<NewsData> | null = null;

async function fetchAllNews(): Promise<NewsData> {
    // Promise.allSettled で一部が失敗しても全滅しないように取得
    // （同期的に例外を投げる取得関数も、ここで拾わずに外へ伝える。古いキャッシュへのフォールバックに使う）
    const results = await Promise.allSettled(NEWS_SOURCES.map(key => FETCHERS[key]()));
    const data = Object.fromEntries(NEWS_SOURCES.map((key, i) => {
        const r = results[i];
        return [key, r.status === 'fulfilled' ? r.value : []];
    })) as Record<NewsKey, NewsItem[]>;
    return { ...data, updatedAt: new Date().toISOString() };
}

export type NewsSource = NewsKey;

// 媒体ごとに、0 件が続いている最初の時刻（取れたら消す）。/api/health が長く続く停止を見つけるのに使う
let emptySince: Partial<Record<NewsSource, string>> = {};

// 前回の記事を残すのはここまで。止まった媒体の古い記事が、最終更新だけ新しいまま出続けないように
const KEEP_PREVIOUS_MS = 24 * 60 * 60 * 1000;

/**
 * 0 件だった媒体は、24 時間までは前回の記事を残す（一時的な失敗で画面から媒体ごと消えないように）。
 * 残したかどうかに関わらず、0 件になった時刻は emptySince に記録する
 */
function keepPreviousOnEmpty(fresh: NewsData, now: number): NewsData {
    const merged = { ...fresh };
    const next: typeof emptySince = {};
    for (const source of NEWS_SOURCES) {
        if (fresh[source].length > 0) continue;
        const since = emptySince[source] ?? new Date(now).toISOString();
        next[source] = since;
        if (now - Date.parse(since) >= KEEP_PREVIOUS_MS) continue;
        const previous = memoryCache?.data[source];
        if (previous && previous.length > 0) merged[source] = previous;
    }
    emptySince = next;
    return merged;
}

export function getNewsEmptySince(): Partial<Record<NewsSource, string>> {
    return emptySince;
}

/** 媒体が欠けたままで、まだ取り直す価値があるか（正常でも 0 件になる媒体は見ない） */
function shouldRetrySoon(data: NewsData, now: number): boolean {
    return NEWS_SOURCES.some(source => {
        const since = emptySince[source];
        return data[source].length === 0 && !UNMONITORED_SOURCES.has(source) && !!since && now - Date.parse(since) < RETRY_SOON_FOR_MS;
    });
}

export type NewsResult =
    | { data: NewsData; cache: 'HIT' | 'MISS' | 'STALE-FALLBACK'; retrySoon: boolean }
    | null;

/** キャッシュ（5分。欠けた媒体があれば1分）か、切れていれば取り直した値。取れず、キャッシュも無ければ null */
export async function getNews(requestRefresh = false): Promise<NewsResult> {
    const now = Date.now();
    const cacheAge = memoryCache ? now - memoryCache.timestamp : Infinity;
    const forceRefresh = requestRefresh && cacheAge >= MIN_REFRESH_INTERVAL_MS;

    // 有効なキャッシュがあれば即座に返却 (外部リクエストBAN防止)
    if (memoryCache && !forceRefresh && cacheAge < (memoryCache.retrySoon ? RETRY_TTL_MS : CACHE_TTL_MS)) {
        return { data: memoryCache.data, cache: 'HIT', retrySoon: memoryCache.retrySoon };
    }

    try {
        if (!inflight) {
            inflight = fetchAllNews().then(fresh => keepPreviousOnEmpty(fresh, now)).finally(() => { inflight = null; });
        }
        const result = await inflight;
        // 取得に時間がかかっても TTL が短くならないよう、取得が終わった時刻を記録する
        const retrySoon = shouldRetrySoon(result, now);
        memoryCache = { data: result, timestamp: Date.now(), retrySoon };
        return { data: result, cache: 'MISS', retrySoon };
    } catch (error) {
        console.error('API Error in /api/news:', error);
        return memoryCache ? { data: memoryCache.data, cache: 'STALE-FALLBACK', retrySoon: memoryCache.retrySoon } : null;
    }
}
