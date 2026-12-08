/** 取得元。fomc / ecb / boj は /api/calendar が公式ページから自動取得し、bls は手動の予定表のみ */
export type EventSource = 'fomc' | 'ecb' | 'boj' | 'bls';

export interface EconomicEvent {
    id: string;
    source: EventSource;
    date: string;          // YYYY-MM-DD
    time: string;          // HH:MM (JST。24時超え表記は使わず翌日の日付にする)
    country: 'US' | 'JP' | 'EU' | 'UK';
    countryName: string;
    flag: string;
    event: string;
    importance: 'high' | 'medium';
    previous: string;
    forecast: string;
    actual?: string;
}

/**
 * 手動の予定表。/api/calendar が公式ページから取れなかったときの予備で、
 * BLS（米雇用統計・CPI）は機械的な取得を拒否されるため、ここが唯一のデータ源。出典:
 *  - FOMC: https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm
 *  - ECB:  https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html
 *  - 日銀: https://www.boj.or.jp/mopo/mpmsche_minu/index.htm
 *  - 米雇用統計 / CPI: https://www.bls.gov/schedule/news_release/
 * 欧州は 10/25、米国は 11/1 に夏時間が終わるので、それ以降は JST で1時間遅くなる（米国は 2027/3/14 から再び夏時間）。
 * 米雇用統計・CPI は BLS の公式日程（empsit.htm / cpi.htm）で 2027/6 分まで確認済み（2026/11/3）。
 * 日銀・ECB の 2027/6 分までは、公式ページを取得して得た日程（同日）。FOMC の 2027/6 分までは
 * FRB の会合日程のページで確認（2026/12/9。公開カレンダーの JSON には、この時点で 2027 年の分が載っていない）。
 * 前回値・予想値は未入力（'—'）。
 */
export const ECONOMIC_EVENTS: EconomicEvent[] = [
    { id: 'static-1', source: 'bls', date: '2026-10-02', time: '21:30', country: 'US', countryName: '米国', flag: '🇺🇸', event: '米 雇用統計 (9月分)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-2', source: 'bls', date: '2026-10-14', time: '21:30', country: 'US', countryName: '米国', flag: '🇺🇸', event: '米 CPI (消費者物価指数, 9月分)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-3', source: 'fomc', date: '2026-10-29', time: '03:00', country: 'US', countryName: '米国', flag: '🇺🇸', event: 'FOMC 政策金利発表 & 議長会見', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-4', source: 'ecb', date: '2026-10-29', time: '22:15', country: 'EU', countryName: 'ユーロ圏', flag: '🇪🇺', event: 'ECB 政策金利発表 & 総裁会見', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-5', source: 'boj', date: '2026-10-30', time: '12:00', country: 'JP', countryName: '日本', flag: '🇯🇵', event: '日銀 金融政策決定会合 結果公表 (時刻は目安)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-6', source: 'bls', date: '2026-11-06', time: '22:30', country: 'US', countryName: '米国', flag: '🇺🇸', event: '米 雇用統計 (10月分)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-7', source: 'bls', date: '2026-11-10', time: '22:30', country: 'US', countryName: '米国', flag: '🇺🇸', event: '米 CPI (消費者物価指数, 10月分)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-8', source: 'bls', date: '2026-12-04', time: '22:30', country: 'US', countryName: '米国', flag: '🇺🇸', event: '米 雇用統計 (11月分)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-9', source: 'fomc', date: '2026-12-10', time: '04:00', country: 'US', countryName: '米国', flag: '🇺🇸', event: 'FOMC 政策金利発表 & 議長会見', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-10', source: 'bls', date: '2026-12-10', time: '22:30', country: 'US', countryName: '米国', flag: '🇺🇸', event: '米 CPI (消費者物価指数, 11月分)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-11', source: 'ecb', date: '2026-12-17', time: '22:15', country: 'EU', countryName: 'ユーロ圏', flag: '🇪🇺', event: 'ECB 政策金利発表 & 総裁会見', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-12', source: 'boj', date: '2026-12-18', time: '12:00', country: 'JP', countryName: '日本', flag: '🇯🇵', event: '日銀 金融政策決定会合 結果公表 (時刻は目安)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-13', source: 'bls', date: '2027-01-08', time: '22:30', country: 'US', countryName: '米国', flag: '🇺🇸', event: '米 雇用統計 (12月分)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-14', source: 'bls', date: '2027-01-13', time: '22:30', country: 'US', countryName: '米国', flag: '🇺🇸', event: '米 CPI (消費者物価指数, 12月分)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-15', source: 'bls', date: '2027-02-05', time: '22:30', country: 'US', countryName: '米国', flag: '🇺🇸', event: '米 雇用統計 (1月分)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-16', source: 'bls', date: '2027-02-11', time: '22:30', country: 'US', countryName: '米国', flag: '🇺🇸', event: '米 CPI (消費者物価指数, 1月分)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-17', source: 'bls', date: '2027-03-05', time: '22:30', country: 'US', countryName: '米国', flag: '🇺🇸', event: '米 雇用統計 (2月分)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-18', source: 'bls', date: '2027-03-10', time: '22:30', country: 'US', countryName: '米国', flag: '🇺🇸', event: '米 CPI (消費者物価指数, 2月分)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-19', source: 'bls', date: '2027-04-02', time: '21:30', country: 'US', countryName: '米国', flag: '🇺🇸', event: '米 雇用統計 (3月分)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-20', source: 'bls', date: '2027-04-13', time: '21:30', country: 'US', countryName: '米国', flag: '🇺🇸', event: '米 CPI (消費者物価指数, 3月分)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-21', source: 'bls', date: '2027-05-07', time: '21:30', country: 'US', countryName: '米国', flag: '🇺🇸', event: '米 雇用統計 (4月分)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-22', source: 'bls', date: '2027-05-12', time: '21:30', country: 'US', countryName: '米国', flag: '🇺🇸', event: '米 CPI (消費者物価指数, 4月分)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-23', source: 'bls', date: '2027-06-04', time: '21:30', country: 'US', countryName: '米国', flag: '🇺🇸', event: '米 雇用統計 (5月分)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-24', source: 'bls', date: '2027-06-10', time: '21:30', country: 'US', countryName: '米国', flag: '🇺🇸', event: '米 CPI (消費者物価指数, 5月分)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-25', source: 'boj', date: '2027-01-22', time: '12:00', country: 'JP', countryName: '日本', flag: '🇯🇵', event: '日銀 金融政策決定会合 結果公表 (時刻は目安)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-26', source: 'ecb', date: '2027-02-04', time: '22:15', country: 'EU', countryName: 'ユーロ圏', flag: '🇪🇺', event: 'ECB 政策金利発表 & 総裁会見', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-27', source: 'boj', date: '2027-03-18', time: '12:00', country: 'JP', countryName: '日本', flag: '🇯🇵', event: '日銀 金融政策決定会合 結果公表 (時刻は目安)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-28', source: 'ecb', date: '2027-03-18', time: '22:15', country: 'EU', countryName: 'ユーロ圏', flag: '🇪🇺', event: 'ECB 政策金利発表 & 総裁会見', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-29', source: 'boj', date: '2027-04-28', time: '12:00', country: 'JP', countryName: '日本', flag: '🇯🇵', event: '日銀 金融政策決定会合 結果公表 (時刻は目安)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-30', source: 'ecb', date: '2027-04-29', time: '21:15', country: 'EU', countryName: 'ユーロ圏', flag: '🇪🇺', event: 'ECB 政策金利発表 & 総裁会見', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-31', source: 'ecb', date: '2027-06-10', time: '21:15', country: 'EU', countryName: 'ユーロ圏', flag: '🇪🇺', event: 'ECB 政策金利発表 & 総裁会見', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-32', source: 'boj', date: '2027-06-11', time: '12:00', country: 'JP', countryName: '日本', flag: '🇯🇵', event: '日銀 金融政策決定会合 結果公表 (時刻は目安)', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-33', source: 'fomc', date: '2027-01-28', time: '04:00', country: 'US', countryName: '米国', flag: '🇺🇸', event: 'FOMC 政策金利発表 & 議長会見', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-34', source: 'fomc', date: '2027-03-18', time: '03:00', country: 'US', countryName: '米国', flag: '🇺🇸', event: 'FOMC 政策金利発表 & 議長会見', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-35', source: 'fomc', date: '2027-04-29', time: '03:00', country: 'US', countryName: '米国', flag: '🇺🇸', event: 'FOMC 政策金利発表 & 議長会見', importance: 'high', previous: '—', forecast: '—' },
    { id: 'static-36', source: 'fomc', date: '2027-06-10', time: '03:00', country: 'US', countryName: '米国', flag: '🇺🇸', event: 'FOMC 政策金利発表 & 議長会見', importance: 'high', previous: '—', forecast: '—' },
];

/** JST で書かれた日付・時刻を絶対時刻に変換する（閲覧端末のタイムゾーンに依存させない） */
export function toJstDate(eventDateStr: string, eventTimeStr: string): Date {
    const [hour, minute] = eventTimeStr.split(':');
    return new Date(`${eventDateStr}T${hour.padStart(2, '0')}:${minute.padStart(2, '0')}:00+09:00`);
}

const ENDED_WINDOW_MS = 4 * 60 * 60 * 1000;
const HIDE_AFTER_MS = 24 * 60 * 60 * 1000;

/** 終了から24時間以上たったイベントを除き、日時順に並べる */
export function getUpcomingEvents(events: EconomicEvent[] = ECONOMIC_EVENTS, now: Date = new Date()): EconomicEvent[] {
    return events
        .filter(e => toJstDate(e.date, e.time).getTime() - now.getTime() > -HIDE_AFTER_MS)
        .sort((a, b) => toJstDate(a.date, a.time).getTime() - toJstDate(b.date, b.time).getTime());
}

/**
 * イベントの開催までの時間カウントダウン文字列を取得する
 */
export function getEventTimeLeft(eventDateStr: string, eventTimeStr: string, now: Date = new Date()): string {
    const eventDate = toJstDate(eventDateStr, eventTimeStr);
    const diffMs = eventDate.getTime() - now.getTime();

    if (diffMs < 0 && diffMs > -ENDED_WINDOW_MS) {
        return '速報対応中 / 開催中';
    }
    if (diffMs <= -ENDED_WINDOW_MS) {
        return '終了';
    }

    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const diffDays = Math.floor(diffHours / 24);

    if (diffDays > 0) {
        return `あと${diffDays}日`;
    } else if (diffHours > 0) {
        return `あと${diffHours}時間`;
    } else {
        const diffMins = Math.floor(diffMs / (1000 * 60));
        return `あと${Math.max(1, diffMins)}分`;
    }
}
