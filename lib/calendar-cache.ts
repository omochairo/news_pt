import { ECONOMIC_EVENTS, EconomicEvent, EventSource, getUpcomingEvents, toJstDate } from './economic-calendar';
import { fetchBojEvents, fetchEcbEvents, fetchFomcEvents } from './calendar-fetch';

/** /api/calendar と /api/health が共有する、中央銀行の日程の取得とキャッシュ */

// 日程はめったに変わらないので、公式ページへの問い合わせは 12 時間に 1 回。取れなかった取得元だけ 1 分後に取り直す
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const RETRY_AFTER_ERROR_MS = 60 * 1000;
const HORIZON_MS = 183 * 24 * 60 * 60 * 1000;

const FETCHERS = { fomc: fetchFomcEvents, ecb: fetchEcbEvents, boj: fetchBojEvents } satisfies Partial<Record<EventSource, () => Promise<EconomicEvent[]>>>;
type FetchedSource = keyof typeof FETCHERS;
const FETCHED_SOURCES = Object.keys(FETCHERS) as FetchedSource[];

interface SourceState {
    /** 最後に取れた日程（過去の会合も含む）。一度も取れていなければ空 */
    events: EconomicEvent[];
    failed: boolean;
    at: number;
}

const states = new Map<FetchedSource, SourceState>();
// 同時に来たリクエストが、それぞれ公式ページへ取りに行かないようにする
const inflight = new Map<FetchedSource, Promise<void>>();

async function refresh(source: FetchedSource) {
    try {
        const events = await FETCHERS[source]();
        // 会合が 1 件も無いのは、ページの作りが変わって読めなくなったとき
        if (events.length === 0) throw new Error('no events');
        states.set(source, { events, failed: false, at: Date.now() });
    } catch (error) {
        console.error(`Calendar fetch failed for ${source}:`, error instanceof Error ? error.message : error);
        states.set(source, { events: states.get(source)?.events ?? [], failed: true, at: Date.now() });
    }
}

async function ensure(source: FetchedSource) {
    const state = states.get(source);
    if (state && Date.now() - state.at < (state.failed ? RETRY_AFTER_ERROR_MS : CACHE_TTL_MS)) return;
    let pending = inflight.get(source);
    if (!pending) {
        pending = refresh(source).finally(() => inflight.delete(source));
        inflight.set(source, pending);
    }
    await pending;
}

export interface CalendarSnapshot {
    events: EconomicEvent[];
    /** live は公式ページの日程、static は手動の予定表だけ */
    sources: Record<string, 'live' | 'static'>;
    /** 直近の取得に失敗した取得元 */
    failed: string[];
    updatedAt: string;
}

export async function getCalendar(): Promise<CalendarSnapshot> {
    await Promise.all(FETCHED_SOURCES.map(ensure));

    const now = new Date();
    const events = ECONOMIC_EVENTS.filter(e => e.source === 'bls');
    const sources: CalendarSnapshot['sources'] = { bls: 'static' };
    for (const source of FETCHED_SOURCES) {
        const fetched = states.get(source)?.events ?? [];
        const live = getUpcomingEvents(fetched, now);
        // 公式の日程より先の分は、手動の予定表で補う（FRB の JSON には翌年の会合がなかなか載らない）
        const lastFetched = Math.max(-Infinity, ...fetched.map(e => toJstDate(e.date, e.time).getTime()));
        events.push(...live, ...ECONOMIC_EVENTS.filter(e => e.source === source && toJstDate(e.date, e.time).getTime() > lastFetched));
        sources[source] = live.length > 0 ? 'live' : 'static';
    }

    // 公式ページには 1〜2 年先まで載っているので、表示は向こう半年に絞る
    const horizon = now.getTime() + HORIZON_MS;
    return {
        events: getUpcomingEvents(events, now).filter(e => toJstDate(e.date, e.time).getTime() <= horizon),
        sources,
        failed: FETCHED_SOURCES.filter(source => states.get(source)?.failed),
        updatedAt: new Date(Math.min(...FETCHED_SOURCES.map(source => states.get(source)!.at))).toISOString(),
    };
}
