import axios from 'axios';
import { MARKETS, Quote24h, WorldQuote, parse24h, parseSparkResponse } from './world-markets';
import { QuotesSnapshot, createQuoteCache, fetchInBatches } from './quote-cache';
import { getJgbQuote } from './jgb-cache';

/**
 * /api/world-markets と /api/market（ニュース画面のティッカー）が共有する取得とキャッシュ。
 * 同じ銘柄を別々に Yahoo へ取りに行かず、両画面の値も揃える
 */

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
// spark API は 1 リクエスト 20 銘柄まで
const BATCH_SIZE = 20;

export type WorldQuotesSnapshot = QuotesSnapshot<WorldQuote>;

const YAHOO_SYMBOLS = MARKETS.filter(m => !m.source).map(m => m.symbol);

const worldCache = createQuoteCache<WorldQuote>(
    async () => {
        // Yahoo の spark と、日本国債 10 年（財務省 CSV、自前で長めにキャッシュ）を並べて取る
        const [yahoo, jgb] = await Promise.all([
            fetchInBatches(YAHOO_SYMBOLS, BATCH_SIZE, async symbols => {
                const url = `https://query1.finance.yahoo.com/v8/finance/spark?symbols=${symbols.map(encodeURIComponent).join(',')}&range=1d&interval=5m`;
                const res = await axios.get(url, { headers: { 'User-Agent': USER_AGENT }, timeout: 5000 });
                return parseSparkResponse(res.data);
            }, 'World markets'),
            getJgbQuote().catch(() => null),
        ]);
        return jgb ? [...yahoo, jgb] : yahoo;
    },
    'World markets',
);

async function fetch24h(symbols: string[], range: '5d' | '1mo'): Promise<Quote24h[]> {
    const url = `https://query1.finance.yahoo.com/v8/finance/spark?symbols=${symbols.map(encodeURIComponent).join(',')}&range=${range}&interval=15m`;
    const res = await axios.get(url, { headers: { 'User-Agent': USER_AGENT }, timeout: 6000 });
    return parse24h(res.data);
}

// 週末をまたいでも直近 24 時間の取引が入るよう 5 日分を 15 分足で取る
const quotes24hCache = createQuoteCache<Quote24h>(
    () => fetchInBatches(MARKETS.filter(m => m.h24).map(m => m.symbol), BATCH_SIZE, async symbols => {
        const quotes = await fetch24h(symbols, '5d');
        // 取引所の休場日をはさむと、Yahoo は先物の 5 日分だけを空で返す（2026 年末に 9 銘柄が消えた）。空の銘柄は 1 か月分で取り直す
        const missing = symbols.filter(s => !quotes.some(q => q.symbol === s));
        if (missing.length === 0) return quotes;
        const retried = await fetch24h(missing, '1mo').catch(error => {
            console.error('24h markets retry failed:', error instanceof Error ? error.message : error);
            return [];
        });
        return [...quotes, ...retried];
    }, '24h markets'),
    '24h markets',
);

/** 相場の値。国債（財務省）だけ取れて Yahoo が全滅しているときも、取れなかったものとして null */
export async function getWorldQuotes(): Promise<WorldQuotesSnapshot | null> {
    const snapshot = await worldCache.get();
    return snapshot && YAHOO_SYMBOLS.some(symbol => symbol in snapshot.quotes) ? snapshot : null;
}
export const getWorldLastFetch = worldCache.getLastFetch;
export const getQuotes24h = quotes24hCache.get;
export const get24hLastFetch = quotes24hCache.getLastFetch;
