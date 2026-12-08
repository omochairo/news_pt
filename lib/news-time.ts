const dayFormat = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric' });
const monthDayFormat = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit' });

/**
 * 記事の時刻の表示（日本時間）。今日なら HH:MM、別の日なら M/D HH:MM、日時が分からなければ空。
 * 開きっぱなしの画面やキャッシュから戻した画面で前日の記事が当日に見えないよう、サーバーでなく表示のたびに作る
 */
export function formatNewsTime(isoDate: string | undefined, now: Date = new Date()): string {
    const date = isoDate ? new Date(isoDate) : null;
    if (!date || Number.isNaN(date.getTime())) return '';
    const time = timeFormat.format(date);
    return dayFormat.format(date) === dayFormat.format(now) ? time : `${monthDayFormat.format(date)} ${time}`;
}
