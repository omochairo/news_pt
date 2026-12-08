'use client';

import { useCallback, useRef, useState } from 'react';
import type { FeedData } from './feed';
import { saveToDailyHistory } from './history';
import { SOURCES } from './sources';
import { usePolling } from './use-polling';

export type NewsData = FeedData & { updatedAt: string };

const NEWS_REFRESH_MS = 5 * 60 * 1000;
// タブ・アプリに戻ってきたとき、これより古ければ取り直す
const STALE_ON_RETURN_MS = 60 * 1000;

/** /api/news の取得と定期更新。取れた記事は閲覧履歴にも残す */
export function useNewsFeed() {
    const [data, setData] = useState<NewsData | null>(null);
    const [loading, setLoading] = useState(true);
    const lastFetchRef = useRef(0);

    // refresh は更新ボタンから。ブラウザと CDN のキャッシュ（5 分）を通さず、サーバーに取り直させる
    const reload = useCallback(async (refresh = false) => {
        lastFetchRef.current = Date.now();
        setLoading(true);
        try {
            const res = refresh ? await fetch('/api/news?refresh=true', { cache: 'no-store' }) : await fetch('/api/news');
            if (!res.ok) throw new Error('Failed to fetch');
            const json: NewsData = await res.json();
            setData(json);
            saveToDailyHistory(SOURCES.flatMap(s => json[s.key] || []));
        } catch (error) {
            console.error('Error fetching news:', error);
        } finally {
            setLoading(false);
        }
    }, []);

    // 5分ごとに更新。裏に回っている間は取りに行かず、戻ってきたときに古ければ取り直す
    // （スマホでアプリに戻ったとき、次の定期更新まで古い記事が出続けていた）
    usePolling(() => {
        if (Date.now() - lastFetchRef.current > STALE_ON_RETURN_MS) reload();
    }, NEWS_REFRESH_MS);

    return { data, loading, reload };
}
