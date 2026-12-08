// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addBookmark, getBookmarks, isBookmarked, removeBookmark } from '../lib/bookmarks';
import { getDailyHistory, saveToDailyHistory } from '../lib/history';
import { getReadUrls, isRead, markAsRead } from '../lib/read-status';
import { FAVORITES_STORAGE_KEY, readFavorites, saveFavorites } from '../lib/favorites';
import {
    ALERTS_CHANGE_EVENT,
    ALERTS_ENABLED_KEY,
    ALERTS_STATE_KEY,
    readAlertState,
    readAlertsEnabled,
    saveAlertState,
    saveAlertsEnabled,
} from '../lib/move-alerts';
import { MARKETS } from '../lib/world-markets';
import type { NewsItem } from '../lib/parser';

const item = (url: string, isoDate?: string): NewsItem => ({ title: `t-${url}`, url, source: 'Reuters', isoDate });

beforeEach(() => localStorage.clear());
afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
});

/** localStorage が使えない環境（プライベートモード・容量超過）を再現する */
function breakStorage() {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('denied'); });
}

describe('bookmarks', () => {
    it('追加は先頭に入り、同じ URL は重ねない。削除・判定ができる', () => {
        addBookmark({ url: 'a', title: 'A', source: 'Nikkei' });
        const list = addBookmark({ url: 'b', title: 'B', source: 'CNN' });
        expect(list.map(b => b.url)).toEqual(['b', 'a']);
        expect(list[0].savedAt).toMatch(/^\d{4}-/);
        expect(addBookmark({ url: 'a', title: 'A2', source: 'Nikkei' })).toHaveLength(2);
        expect(isBookmarked('a')).toBe(true);
        expect(removeBookmark('a').map(b => b.url)).toEqual(['b']);
        expect(isBookmarked('a')).toBe(false);
    });

    it('形の壊れた要素だけを捨てる', () => {
        localStorage.setItem('vantage-point-bookmarks', JSON.stringify([null, 'x', { url: 1 }, { url: 'a', title: 'A', source: 'CNN', savedAt: '' }]));
        expect(getBookmarks().map(b => b.url)).toEqual(['a']);
    });

    it('保存できない間も続けて追加でき、保存できるようになったらまとめて残る', () => {
        const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
        addBookmark({ url: 'a', title: 'A', source: 'CNN' });
        expect(addBookmark({ url: 'b', title: 'B', source: 'CNN' }).map(b => b.url)).toEqual(['b', 'a']);
        spy.mockRestore();
        addBookmark({ url: 'c', title: 'C', source: 'CNN' });
        expect(JSON.parse(localStorage.getItem('vantage-point-bookmarks')!).map((b: { url: string }) => b.url)).toEqual(['c', 'b', 'a']);
    });

    it('壊れた保存値は空として扱う', () => {
        localStorage.setItem('vantage-point-bookmarks', '{');
        expect(getBookmarks()).toEqual([]);
    });
});

describe('history', () => {
    it('配信日（JST）ごとに新しい順で重複なしに入れる。日時の無い記事は最初に取得した日に置く', () => {
        vi.useFakeTimers({ now: new Date('2026-10-01T15:30:00Z'), toFake: ['Date'] }); // JST 10/2 00:30
        saveToDailyHistory([item('a', '2026-10-01T14:00:00Z'), item('b', '2026-10-01T15:00:00Z'), item('old', '2026-09-20T00:00:00Z')]);
        saveToDailyHistory([item('a', '2026-10-01T14:00:00Z'), item('c'), item('future', '2026-10-05T00:00:00Z')]);
        const days = () => getDailyHistory().map(d => [d.date, d.items.map(i => i.url)]);
        const before = [['2026-09-20', ['old']], ['2026-10-01', ['a']]];
        // 先の日付の記事は、その日が来るまで取得した日に置く
        expect(days()).toEqual([...before, ['2026-10-02', ['future', 'b', 'c']]]);

        vi.setSystemTime(new Date('2026-10-02T15:30:00Z')); // 翌日も一覧に残っている
        saveToDailyHistory([item('c'), item('d')]);
        expect(days()).toEqual([...before, ['2026-10-02', ['future', 'b', 'c']], ['2026-10-03', ['d']]]);
    });

    it('取得日で分けていた頃の保存値を配信日に移し、日をまたいだ重複を除く', () => {
        const a = item('a', '2026-09-30T01:00:00Z');
        localStorage.setItem('vantage-point-history', JSON.stringify([{ date: '2026-09-30', items: [a] }, { date: '2026-10-01', items: [a, item('b', '2026-09-30T02:00:00Z')] }]));
        vi.useFakeTimers({ now: new Date('2026-10-01T03:00:00Z'), toFake: ['Date'] });
        saveToDailyHistory([item('c', '2026-10-01T02:00:00Z')]);
        expect(getDailyHistory().map(d => [d.date, d.items.map(i => i.url)])).toEqual([['2026-09-30', ['b', 'a']], ['2026-10-01', ['c']]]);
    });

    it('端末の時計が戻っていても、保存済みの日を 1 日にまとめない', () => {
        const days = ['2026-09-29', '2026-09-30'].map(date => ({ date, items: [item(date, `${date}T01:00:00Z`)] }));
        localStorage.setItem('vantage-point-history', JSON.stringify(days));
        vi.useFakeTimers({ now: new Date('2026-09-01T03:00:00Z'), toFake: ['Date'] });
        saveToDailyHistory([item('a')]);
        expect(getDailyHistory().map(d => d.date)).toEqual(['2026-09-01', '2026-09-29', '2026-09-30']);
    });

    it('1 日 1000 件・30 日分までに抑える', () => {
        const old = Array.from({ length: 30 }, (_, i) => ({ date: `2026-08-${String(i + 1).padStart(2, '0')}`, items: [item(`old${i}`)] }));
        localStorage.setItem('vantage-point-history', JSON.stringify(old));
        vi.useFakeTimers({ now: new Date('2026-10-01T14:00:00Z'), toFake: ['Date'] });
        saveToDailyHistory(Array.from({ length: 1010 }, (_, i) => item(`u${i}`, new Date(Date.UTC(2026, 9, 1, 0, 0, i)).toISOString())));
        const history = getDailyHistory();
        expect(history).toHaveLength(30);
        expect(history[0].date).toBe('2026-08-02');
        expect(history.at(-1)!.date).toBe('2026-10-01');
        expect(history.at(-1)!.items).toHaveLength(1000);
        expect(history.at(-1)!.items[0].url).toBe('u1009');
    });

    it('全体が 200 万文字を超えたら古い日から削る（ブックマークや既読の保存に容量を残す）', () => {
        const days = ['2026-09-28', '2026-09-29', '2026-09-30'].map(date => ({ date, items: [{ ...item(date), title: 'x'.repeat(800_000) }] }));
        localStorage.setItem('vantage-point-history', JSON.stringify(days));
        vi.useFakeTimers({ now: new Date('2026-10-01T03:00:00Z'), toFake: ['Date'] });
        saveToDailyHistory([item('a')]);
        expect(getDailyHistory().map(d => d.date)).toEqual(['2026-09-29', '2026-09-30', '2026-10-01']);
    });

    it('表示に使う項目だけを残し、壊れた日・記事は捨てる', () => {
        localStorage.setItem('vantage-point-history', JSON.stringify([null, { date: '2026-09-30' }, { date: '2026-09-30', items: [null, { url: 1 }, { ...item('old'), time: '10:00' }] }]));
        vi.useFakeTimers({ now: new Date('2026-10-01T03:00:00Z'), toFake: ['Date'] });
        saveToDailyHistory([{ ...item('a'), paywall: true }]);
        expect(JSON.parse(localStorage.getItem('vantage-point-history')!)).toEqual([
            { date: '2026-09-30', items: [{ title: 't-old', url: 'old', source: 'Reuters' }] },
            { date: '2026-10-01', items: [{ title: 't-a', url: 'a', source: 'Reuters' }] },
        ]);
    });

    it('容量を超えたら古い日から削って保存し直す。当日だけでも入らなければあきらめる', () => {
        const days = ['2026-09-28', '2026-09-29', '2026-09-30'].map(date => ({ date, items: [item(date)] }));
        localStorage.setItem('vantage-point-history', JSON.stringify(days));
        vi.useFakeTimers({ now: new Date('2026-10-01T03:00:00Z'), toFake: ['Date'] });
        const original = Storage.prototype.setItem;
        let maxDays = 2;
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
            if (JSON.parse(value).length > maxDays) throw new DOMException('full', 'QuotaExceededError');
            original.call(this, key, value);
        });
        saveToDailyHistory([item('a')]);
        expect(getDailyHistory().map(d => d.date)).toEqual(['2026-09-30', '2026-10-01']);

        maxDays = 0;
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        saveToDailyHistory([item('b')]);
        expect(error).toHaveBeenCalled();
        expect(getDailyHistory().map(d => d.date)).toEqual(['2026-09-30', '2026-10-01']);
    });

    it('空の入力では書かず、保存に失敗してもエラーを外へ投げない', () => {
        saveToDailyHistory([]);
        expect(localStorage.getItem('vantage-point-history')).toBeNull();
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        breakStorage();
        expect(() => saveToDailyHistory([item('a')])).not.toThrow();
        expect(error).toHaveBeenCalled();
        expect(getDailyHistory()).toEqual([]);
    });
});

describe('read-status', () => {
    it('既読を追加し、1000 件を超えたら古い順に捨てる', () => {
        localStorage.setItem('vantage-point-read-urls', JSON.stringify(Array.from({ length: 1000 }, (_, i) => `u${i}`)));
        const set = markAsRead('new');
        expect(set.size).toBe(1000);
        expect(set.has('u0')).toBe(false);
        expect(isRead('new', set)).toBe(true);
        // 既読済み・空の URL は何も変えない
        expect(markAsRead('new').size).toBe(1000);
        expect(markAsRead('').size).toBe(1000);
    });

    it('保存に失敗したら読める範囲の値を返す', () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        breakStorage();
        expect(markAsRead('a').size).toBe(0);
        expect(getReadUrls().size).toBe(0);
    });
});

describe('favorites の保存', () => {
    it('保存した値を読み戻せる', () => {
        const [a, b] = MARKETS.map(m => m.symbol);
        saveFavorites([b, a]);
        expect(localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(JSON.stringify([b, a]));
        expect(readFavorites()).toEqual([a, b]);
    });

    it('localStorage が使えなくても落ちない', () => {
        breakStorage();
        expect(() => saveFavorites(['x'])).not.toThrow();
        expect(readFavorites()).toEqual([]);
    });
});

describe('move-alerts の保存', () => {
    it('オン・オフを保存し、変更をイベントで知らせる', () => {
        const listener = vi.fn();
        window.addEventListener(ALERTS_CHANGE_EVENT, listener);
        saveAlertsEnabled(true);
        expect(localStorage.getItem(ALERTS_ENABLED_KEY)).toBe('on');
        expect(readAlertsEnabled()).toBe(true);
        saveAlertsEnabled(false);
        expect(readAlertsEnabled()).toBe(false);
        expect(listener).toHaveBeenCalledTimes(2);
        window.removeEventListener(ALERTS_CHANGE_EVENT, listener);
    });

    it('通知済みの状態は数値だけ読み戻し、壊れた値は空にする', () => {
        saveAlertState({ 'JPY=X': 2 });
        expect(readAlertState()).toEqual({ 'JPY=X': 2 });
        localStorage.setItem(ALERTS_STATE_KEY, JSON.stringify({ 'JPY=X': 'x', 'BTC-JPY': -3 }));
        expect(readAlertState()).toEqual({ 'BTC-JPY': -3 });
        localStorage.setItem(ALERTS_STATE_KEY, '[1]');
        expect(readAlertState()).toEqual({});
        localStorage.setItem(ALERTS_STATE_KEY, '{');
        expect(readAlertState()).toEqual({});
    });

    it('localStorage が使えなくても落ちない', () => {
        breakStorage();
        expect(() => saveAlertsEnabled(true)).not.toThrow();
        expect(() => saveAlertState({ a: 1 })).not.toThrow();
        expect(readAlertsEnabled()).toBe(false);
        expect(readAlertState()).toEqual({});
    });
});
