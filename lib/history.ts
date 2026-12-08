import type { NewsItem } from './parser';

const HISTORY_KEY = 'vantage-point-history';
const MAX_ITEMS_PER_DAY = 1000;
const MAX_DAYS = 30;
// 全体の上限（文字数）。記事 1 件が約 230 文字なので約 8,700 件分。localStorage は約 5MB で、
// 1 文字を 2 バイトと数えるブラウザでは約 260 万文字しか入らないので、ブックマークや既読の分を残す
const MAX_CHARS = 2_000_000;

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const jstDay = (epoch: number) => new Date(epoch + JST_OFFSET_MS).toISOString().slice(0, 10);

/** アーカイブの表示に使う項目だけを残す（localStorage の容量を抑える） */
export type HistoryItem = Pick<NewsItem, 'title' | 'url' | 'source' | 'isoDate'>;

export interface DailyHistory {
    date: string; // YYYY-MM-DD format
    items: HistoryItem[];
}

function toEpoch(item: HistoryItem): number {
    const t = item.isoDate ? new Date(item.isoDate).getTime() : NaN;
    return Number.isNaN(t) ? 0 : t;
}

function toHistoryItem({ title, url, source, isoDate }: HistoryItem): HistoryItem {
    return { title, url, source, isoDate };
}

function isHistoryItem(value: unknown): value is HistoryItem {
    const v = value as Partial<HistoryItem> | null;
    return !!v && typeof v === 'object' && typeof v.url === 'string' && typeof v.title === 'string';
}

/** 保存値を読む。壊れた日・記事は捨て、残りを使う */
function parseHistory(raw: string | null): DailyHistory[] {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
        .filter((d): d is { date: string; items: unknown[] } => !!d && typeof d.date === 'string' && Array.isArray(d.items))
        .map(d => ({ date: d.date, items: d.items.filter(isHistoryItem).map(toHistoryItem) }));
}

/** 保存する。上限を超える分は古い日から削る。それでも入らなければ、最新の日だけになるまで 2 割ずつ減らして入れ直す */
function write(history: DailyHistory[]) {
    const days = history.map(day => JSON.stringify(day));
    let total = days.reduce((sum, day) => sum + day.length + 1, 1);
    for (let budget = MAX_CHARS; ; budget = total * 0.8) {
        while (total > budget && days.length > 1) total -= days.shift()!.length + 1;
        try {
            localStorage.setItem(HISTORY_KEY, `[${days.join(',')}]`);
            return;
        } catch (e) {
            const full = e instanceof DOMException && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED');
            if (!full || days.length <= 1) throw e;
        }
    }
}

/**
 * 配信日（JST）ごとに分け直す。同じ記事は 1 件にする。配信日時の無い記事は、最初に取得した日に置く。
 * 取得日で分けていた頃の保存値も、ここで配信日に移る
 */
function groupByDay(days: DailyHistory[], today: string): DailyHistory[] {
    const byDay = new Map<string, HistoryItem[]>();
    const seen = new Set<string>();
    for (const { date, items } of days) {
        for (const item of items) {
            if (seen.has(item.url)) continue;
            seen.add(item.url);
            const epoch = toEpoch(item);
            const published = epoch ? jstDay(epoch) : date;
            // 配信日が先になっている記事（配信元か端末の時計のずれ）は、その日が来るまで今ある日に置く
            const day = published > today ? date : published;
            const list = byDay.get(day);
            if (list) list.push(item);
            else byDay.set(day, [item]);
        }
    }
    return [...byDay]
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-MAX_DAYS)
        .map(([date, items]) => ({ date, items: items.sort((a, b) => toEpoch(b) - toEpoch(a)).slice(0, MAX_ITEMS_PER_DAY) }));
}

/**
 * 取得したニュースを、配信日ごとの履歴としてローカルストレージにマージ保存する
 */
export function saveToDailyHistory(news: NewsItem[]) {
    if (typeof window === 'undefined' || news.length === 0) return;

    try {
        const history = getDailyHistory();
        const existingUrls = new Set(history.flatMap(day => day.items.map(i => i.url)));
        const added = news.filter(item => !existingUrls.has(item.url));
        if (added.length === 0) return;

        const today = jstDay(Date.now());
        write(groupByDay([...history, { date: today, items: added.map(toHistoryItem) }], today));
    } catch (e) {
        console.error('Failed to save daily history', e);
    }
}

/**
 * 保存された日別履歴の全データを取得する
 */
export function getDailyHistory(): DailyHistory[] {
    if (typeof window === 'undefined') return [];
    try {
        return parseHistory(localStorage.getItem(HISTORY_KEY));
    } catch {
        return [];
    }
}
