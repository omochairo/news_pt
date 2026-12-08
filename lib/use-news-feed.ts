'use client';

import { useCallback, useRef, useState } from 'react';
import { type FeedData, mergeFeed } from './feed';
import { saveToDailyHistory } from './history';
import { SOURCES, type NewsKey } from './sources';
import { usePolling } from './use-polling';

export type NewsData = FeedData & { updatedAt: string };

const NEWS_REFRESH_MS = 5 * 60 * 1000;
// タブ・アプリに戻ってきたとき、これより古ければ取り直す
const STALE_ON_RETURN_MS = 60 * 1000;
// 0 件で届いた媒体の記事を画面に残す期間（news-cache.ts と同じ長さ）。
// サーバーが前回の記事で埋めている間は届いた扱いになるので、開いたままのタブでは合わせて最長 48 時間残る
const KEEP_PREVIOUS_MS = 24 * 60 * 60 * 1000;

/** /api/news の取得と定期更新。取れた記事は閲覧履歴にも残す */
export function useNewsFeed() {
    const [data, setData] = useState<NewsData | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    const lastFetchRef = useRef(0);
    // 取得が重なったとき、最後に始めたものだけが「更新中」と「失敗」の表示を決める
    const requestRef = useRef(0);
    // 表示中の記事をサーバーが取得した時刻
    const shownAtRef = useRef(0);
    // 媒体ごとに、最後に 1 件以上届いた時刻
    const receivedAtRef = useRef(new Map<NewsKey, number>());

    // refresh は更新ボタンから。ブラウザと CDN のキャッシュ（5 分）を通さず、サーバーに取り直させる
    const reload = useCallback(async (refresh = false) => {
        const request = ++requestRef.current;
        lastFetchRef.current = Date.now();
        setLoading(true);
        try {
            // 自動の更新は、ブラウザに残った応答を使わず CDN に確かめる（戻ってきても 5 分間同じ記事が出ていた）
            const res = refresh
                ? await fetch('/api/news?refresh=true', { cache: 'no-store' })
                : await fetch('/api/news', { cache: 'no-cache' });
            if (!res.ok) throw new Error('Failed to fetch');
            const json: NewsData = await res.json();
            // 遅れて届いた応答や、更新ボタンより前に CDN に置かれた応答で、新しい一覧を古い方へ戻さない
            const fetchedAt = Date.parse(json.updatedAt) || 0;
            const outdated = fetchedAt < shownAtRef.current;
            // 先に始めた取得でも、画面が新しくなるなら失敗の表示は消す。捨てる応答では、最後の取得のときだけ消す
            if (!outdated || request === requestRef.current) setError(false);
            if (outdated) return;
            shownAtRef.current = fetchedAt;

            const now = Date.now();
            const receivedAt = receivedAtRef.current;
            for (const { key } of SOURCES) if (json[key]?.length) receivedAt.set(key, now);
            const keep = new Set([...receivedAt].filter(([, at]) => now - at < KEEP_PREVIOUS_MS).map(([key]) => key));
            setData(prev => mergeFeed(prev, json, keep));
            saveToDailyHistory(SOURCES.flatMap(s => json[s.key] || []));
        } catch (e) {
            console.error('Error fetching news:', e);
            if (request === requestRef.current) setError(true);
        } finally {
            if (request === requestRef.current) setLoading(false);
        }
    }, []);

    // 5分ごとに更新。裏に回っている間は取りに行かず、戻ってきたときに古ければ取り直す
    // （スマホでアプリに戻ったとき、次の定期更新まで古い記事が出続けていた）
    usePolling(() => {
        if (Date.now() - lastFetchRef.current > STALE_ON_RETURN_MS) reload();
    }, NEWS_REFRESH_MS);

    return { data, loading, error, reload };
}
