import axios from 'axios';
import { JgbRow, MOF_ALL_CSV, MOF_CURRENT_CSV, QUOTE_HISTORY_DAYS, mergeRows, parseMofCsv, toJgbHistory, toJgbQuote } from './jgb';
import type { HistoryRange, QuoteHistory, WorldQuote } from './world-markets';

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// 日次（翌営業日の朝に更新）なので長めに持つ。全期間の CSV は約 1.2MB あるので、要るときだけ取る
const CURRENT_TTL_MS = 60 * 60 * 1000;
const ALL_TTL_MS = 6 * 60 * 60 * 1000;
// 取得に失敗したら、この間は取りに行かない（障害中に毎リクエスト最大 10 秒待たないため）
const RETRY_AFTER_ERROR_MS = 60 * 1000;

/** 期限つきキャッシュと同時要求の集約。取れなかったときは古い値があればそれを使う */
function cachedRows(url: string, ttl: number) {
    let cache: { rows: JgbRow[]; at: number } | null = null;
    let inflight: Promise<JgbRow[]> | null = null;
    let failedAt = -Infinity; // 一度も取れていないまま失敗した取得の、始めた時刻

    return async function load(): Promise<JgbRow[]> {
        if (cache && Date.now() - cache.at < ttl) return cache.rows;
        const startedAt = Date.now();
        if (!cache && !inflight && startedAt - failedAt < RETRY_AFTER_ERROR_MS) throw new Error(`MOF CSV failed recently: ${url}`);
        try {
            if (!inflight) {
                inflight = axios.get(url, { headers: { 'User-Agent': USER_AGENT }, timeout: 10000, responseType: 'text' })
                    .then(res => parseMofCsv(String(res.data)))
                    .finally(() => { inflight = null; });
            }
            const rows = await inflight;
            // 200 で HTML のエラーページなどが返ると行が 0 件になる。取得済みの行があるならそれを捨てず、
            // 1 分後に取り直すまで前の値を使う
            if (rows.length === 0 && cache && cache.rows.length > 0) {
                console.error(`MOF CSV had no rows for ${url}; keeping previous data`);
                cache = { rows: cache.rows, at: Date.now() - ttl + RETRY_AFTER_ERROR_MS };
                return cache.rows;
            }
            // 最初から 0 件のときも TTL いっぱい（最長 6 時間）空のまま持たず、1 分後に取り直す
            cache = { rows, at: rows.length === 0 ? Date.now() - ttl + RETRY_AFTER_ERROR_MS : Date.now() };
            return rows;
        } catch (error) {
            console.error(`MOF CSV fetch failed for ${url}:`, error instanceof Error ? error.message : error);
            if (cache) {
                cache = { rows: cache.rows, at: Date.now() - ttl + RETRY_AFTER_ERROR_MS };
                return cache.rows;
            }
            failedAt = startedAt;
            throw error;
        }
    };
}

const loadCurrent = cachedRows(MOF_CURRENT_CSV, CURRENT_TTL_MS);
const loadAll = cachedRows(MOF_ALL_CSV, ALL_TTL_MS);

// 現在値は当月分だけで出せるので、チャートの補完のために相場全体を待たせるのはここまで
const BACKFILL_WAIT_MS = 3000;

/** 待ち時間を過ぎたら空で返す。取得は続くので、次の回には間に合う */
function rowsWithin(rows: Promise<JgbRow[]>, ms: number): Promise<JgbRow[]> {
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<JgbRow[]>(resolve => { timer = setTimeout(() => resolve([]), ms); });
    return Promise.race([rows, timeout]).finally(() => clearTimeout(timer));
}

/** 現在値・前日と、直近 20 営業日の推移。当月分で足りない分は全期間の CSV（前月末まで）で補う */
export async function getJgbQuote(): Promise<WorldQuote | null> {
    const current = await loadCurrent().catch(() => [] as JgbRow[]);
    if (current.length >= QUOTE_HISTORY_DAYS) return toJgbQuote(current);
    const loading = loadAll().catch(() => [] as JgbRow[]);
    const all = await (current.length >= 2 ? rowsWithin(loading, BACKFILL_WAIT_MS) : loading);
    return toJgbQuote(mergeRows(all, current));
}

/** 詳細チャート。全期間の CSV（前月末まで）に当月分を重ねる */
export async function getJgbHistory(range: HistoryRange): Promise<QuoteHistory | null> {
    const [all, current] = await Promise.all([loadAll(), loadCurrent().catch(() => [] as JgbRow[])]);
    return toJgbHistory(mergeRows(all, current), range);
}
