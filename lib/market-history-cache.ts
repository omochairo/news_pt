import axios from 'axios';
import { HISTORY_RANGES, HistoryRange, QuoteHistory, keepRecentDays, parseHistory } from './world-markets';
import { JGB10Y_SYMBOL } from './jgb';
import { getJgbHistory } from './jgb-cache';

/** /api/world-markets/history と /api/health が共有する、詳細チャートの取得とキャッシュ */

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// 詳細チャートは開いたときだけ取りに行く。長い期間ほど足が粗いので長めに持つ
export const HISTORY_TTL_MS: Record<HistoryRange, number> = {
    '5d': 5 * 60 * 1000,
    '1mo': 30 * 60 * 1000,
    '1y': 6 * 60 * 60 * 1000,
};

// キーは銘柄×期間に限られる（最大 53×3）ので、上限を設けずに持つ
const cache = new Map<string, { data: QuoteHistory; timestamp: number }>();
const inflight = new Map<string, Promise<QuoteHistory | null>>();

async function fetchHistory(symbol: string, range: HistoryRange): Promise<QuoteHistory | null> {
    // 日本国債 10 年は Yahoo に無いので、財務省の日次 CSV から作る
    if (symbol === JGB10Y_SYMBOL) return getJgbHistory(range);
    const interval = HISTORY_RANGES.find(r => r.id === range)!.interval;
    const fetchSpark = async (yahooRange: HistoryRange): Promise<unknown> => {
        const url = `https://query1.finance.yahoo.com/v8/finance/spark?symbols=${encodeURIComponent(symbol)}&range=${yahooRange}&interval=${interval}`;
        return (await axios.get(url, { headers: { 'User-Agent': USER_AGENT }, timeout: 6000 })).data;
    };
    const history = parseHistory(await fetchSpark(range), symbol, range);
    if (history || range !== '5d') return history;
    // 取引所の休場日をはさむと、Yahoo は先物の 5 日分だけを空で返す。1 か月分から直近 5 日を切り出す
    return parseHistory(keepRecentDays(await fetchSpark('1mo'), symbol, 5), symbol, range);
}

/** キャッシュか、切れていれば取り直した推移。取れなかったときは前回の値を stale で返し、それも無ければ null */
export async function getMarketHistory(symbol: string, range: HistoryRange): Promise<{ data: QuoteHistory; stale: boolean } | null> {
    const key = `${symbol}|${range}`;
    const cached = cache.get(key);
    if (cached && Date.now() - cached.timestamp < HISTORY_TTL_MS[range]) return { data: cached.data, stale: false };

    try {
        let pending = inflight.get(key);
        if (!pending) {
            pending = fetchHistory(symbol, range).finally(() => inflight.delete(key));
            inflight.set(key, pending);
        }
        const data = await pending;
        if (data) {
            cache.set(key, { data, timestamp: Date.now() });
            return { data, stale: false };
        }
    } catch (error) {
        console.error(`History fetch failed for ${key}:`, error instanceof Error ? error.message : error);
    }
    return cached ? { data: cached.data, stale: true } : null;
}
