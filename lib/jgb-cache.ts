import axios from 'axios';
import { after } from 'next/server';
import { JgbRow, MOF_ALL_CSV, MOF_CURRENT_CSV, QUOTE_HISTORY_DAYS, mergeRows, parseMofCsv, toJgbHistory, toJgbQuote } from './jgb';
import type { HistoryRange, QuoteHistory, WorldQuote } from './world-markets';

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// 日次（翌営業日の朝に更新）なので長めに持つ。全期間の CSV は約 1.2MB あるので、要るときだけ取る
const CURRENT_TTL_MS = 60 * 60 * 1000;
const ALL_TTL_MS = 6 * 60 * 60 * 1000;
// 取れなかったら、この間は取りに行かない（障害中に毎リクエスト待たないため）
const RETRY_AFTER_ERROR_MS = 60 * 1000;
// 詳細チャートに古い行を使うのはここまで（ほかの銘柄の前回値と同じ長さ）
const KEEP_PREVIOUS_MS = 24 * 60 * 60 * 1000;

// 先頭の行（表題。列の数だけ , が並ぶ）。文字コードが違って文字は読めないので、列の数で見分ける
const CSV_FIRST_LINE = /^[^,<\r\n]*(?:,[^,<\r\n]*){10}/;

interface RowsLoader {
    /** 期限内の行。取れなければ例外 */
    fresh(): Promise<JgbRow[]>;
    /** 取れないとき・waitMs を過ぎても届かないときは、24 時間前までに取れた行で代える（取得は続くので、次の回には間に合う） */
    orPrevious(waitMs?: number): Promise<JgbRow[]>;
}

/** 終わるか、待ち時間を過ぎるまで待つ */
function settledWithin(pending: Promise<void>, ms: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<void>(resolve => { timer = setTimeout(resolve, ms); });
    return Promise.race([pending, timeout]).finally(() => clearTimeout(timer));
}

/**
 * 応答を返した後も、取得が終わるまで関数を止めさせない。
 * Netlify は応答を返すと関数を止めるので、これが無いと待ち切れなかった取得が進まず、次の回にも間に合わない
 */
function finishAfterResponse(pending: Promise<void>) {
    try {
        after(() => pending);
    } catch {
        // リクエストの外（テストなど）では after を使えない。取得はそのまま続く
    }
}

/** 期限つきキャッシュと同時要求の集約 */
function cachedRows(url: string, ttl: number, timeout: number): RowsLoader {
    let cache: { rows: JgbRow[]; at: number } | null = null;
    let inflight: Promise<void> | null = null;
    let nextFetchAt = -Infinity;

    async function refresh() {
        const startedAt = Date.now();
        try {
            const res = await axios.get(url, { headers: { 'User-Agent': USER_AGENT }, timeout, responseType: 'text' });
            const text = String(res.data);
            // 200 で返る HTML のエラーページなどは失敗にする。月初の当月分は、見出しだけで 0 行のことがあるので失敗にしない
            if (!CSV_FIRST_LINE.test(text)) throw new Error('not a CSV');
            cache = { rows: parseMofCsv(text), at: Date.now() };
            nextFetchAt = cache.at + ttl;
        } catch (error) {
            console.error(`MOF CSV fetch failed for ${url}:`, error instanceof Error ? error.message : error);
            nextFetchAt = startedAt + RETRY_AFTER_ERROR_MS;
        }
    }

    async function load(maxAge: number, waitMs?: number): Promise<JgbRow[]> {
        if (inflight || Date.now() >= nextFetchAt) {
            inflight ??= refresh().finally(() => { inflight = null; });
            const pending = inflight;
            await (waitMs === undefined ? pending : settledWithin(pending, waitMs));
            if (inflight === pending) finishAfterResponse(pending);
        }
        if (cache && Date.now() - cache.at < maxAge) return cache.rows;
        throw new Error(`MOF CSV unavailable: ${url}`);
    }

    return { fresh: () => load(ttl), orPrevious: waitMs => load(KEEP_PREVIOUS_MS, waitMs) };
}

// 当月分は 1KB 弱なので短く切る。当月分を待ってから全期間を待つことがあり、合わせて 10 秒までに収める
const currentCsv = cachedRows(MOF_CURRENT_CSV, CURRENT_TTL_MS, 5000);
const allCsv = cachedRows(MOF_ALL_CSV, ALL_TTL_MS, 10000);

// 現在値は当月分だけで出せるので、チャートの補完のために相場全体を待たせるのはここまで
const BACKFILL_WAIT_MS = 3000;
// 月初で当月分が 2 行に満たないときは、全期間の CSV が無いと現在値を出せない
const REQUIRED_WAIT_MS = 5000;

// 最新の行がこれより古ければ、現在値として出さない（年末年始の休みより長く取る）
const MAX_QUOTE_AGE_MS = 10 * 24 * 60 * 60 * 1000;

/**
 * 現在値・前日と、直近 20 営業日の推移。当月分で足りない分は全期間の CSV（前月末まで）で補う。
 * 当月分が取れない回は null にする（前回の値を 24 時間まで残すのは quote-cache.ts。
 * ここで古い値や前月末の値を返すと、取れたものとして数えられ、いつまでも消えない）
 */
export async function getJgbQuote(): Promise<WorldQuote | null> {
    const current = await currentCsv.fresh().catch(() => null);
    if (!current) return null;
    let rows = current;
    if (current.length < QUOTE_HISTORY_DAYS) {
        const all = await allCsv.orPrevious(current.length >= 2 ? BACKFILL_WAIT_MS : REQUIRED_WAIT_MS).catch(() => [] as JgbRow[]);
        rows = mergeRows(all, current);
    }
    const quote = toJgbQuote(rows);
    return quote?.lastTradeAt && Date.now() - Date.parse(quote.lastTradeAt) < MAX_QUOTE_AGE_MS ? quote : null;
}

/** 詳細チャート。全期間の CSV（前月末まで）に当月分を重ねる */
export async function getJgbHistory(range: HistoryRange): Promise<QuoteHistory | null> {
    const [all, current] = await Promise.all([allCsv.orPrevious(), currentCsv.orPrevious().catch(() => [] as JgbRow[])]);
    return toJgbHistory(mergeRows(all, current), range);
}
