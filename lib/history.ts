import type { NewsItem } from './parser';

const HISTORY_KEY = 'vantage-point-history';
const MAX_ITEMS_PER_DAY = 300;
const MAX_DAYS = 30;

const jstDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' });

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

/** 保存する。容量を超えたら、当日だけになるまで古い日から削って入れ直す */
function write(history: DailyHistory[]) {
    for (let days = history; ; days = days.slice(1)) {
        try {
            localStorage.setItem(HISTORY_KEY, JSON.stringify(days));
            return;
        } catch (e) {
            const full = e instanceof DOMException && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED');
            if (!full || days.length <= 1) throw e;
        }
    }
}

/**
 * 取得したニュースを本日の履歴としてローカルストレージにマージ保存する
 */
export function saveToDailyHistory(news: NewsItem[]) {
    if (typeof window === 'undefined' || news.length === 0) return;

    try {
        const history = getDailyHistory();
        const todayDate = jstDay.format(new Date());

        let today = history.find(h => h.date === todayDate);
        if (!today) {
            today = { date: todayDate, items: [] };
            history.push(today);
        }

        const existingUrls = new Set(today.items.map(i => i.url));
        const added = news.filter(item => !existingUrls.has(item.url));
        if (added.length === 0) return;

        // 新しい順に並べ、1 日あたりの件数と日数に上限を設ける
        today.items = [...today.items, ...added.map(toHistoryItem)]
            .sort((a, b) => toEpoch(b) - toEpoch(a))
            .slice(0, MAX_ITEMS_PER_DAY);
        write(history.slice(-MAX_DAYS));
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
