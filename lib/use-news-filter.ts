'use client';

import { useCallback, useMemo, useState } from 'react';
import { getArticleMeta } from './article-meta';
import type { NewsCategory } from './categorizer';
import { type FeedData, collectBySources, compareByDateDesc, countByCategory, dropCrossSourceDuplicates, filterItems } from './feed';
import type { NewsItem, NewsSource } from './parser';
import { SOURCES } from './sources';

interface Options {
    initialSources: readonly NewsSource[];
    /** 既読を隠すときの既読 URL。隠さないなら null（既読にするたびに全件を絞り込み直さない） */
    hiddenUrls?: ReadonlySet<string> | null;
}

/** 媒体・カテゴリ・検索の絞り込み。通常表示と、2 画面表示の各パネルが使う */
export function useNewsFilter(data: FeedData | null, { initialSources, hiddenUrls = null }: Options) {
    const [search, setSearch] = useState('');
    const [category, setCategory] = useState<NewsCategory>('all');
    const [sources, setSources] = useState<Set<NewsSource>>(() => new Set(initialSources));

    // 最後の1媒体は外せない
    const toggleSource = useCallback((source: NewsSource) => {
        setSources(prev => {
            const next = new Set(prev);
            if (next.has(source)) {
                if (next.size > 1) next.delete(source);
            } else {
                next.add(source);
            }
            return next;
        });
    }, []);

    const sourceItems = useMemo(() => dropCrossSourceDuplicates(collectBySources(data, sources)), [data, sources]);
    const categoryCounts = useMemo(() => countByCategory(sourceItems), [sourceItems]);
    const items = useMemo(
        () => filterItems(sourceItems, { search, category, hiddenUrls }).sort(compareByDateDesc),
        [sourceItems, search, category, hiddenUrls],
    );

    return { search, setSearch, category, setCategory, sources, toggleSource, categoryCounts, items };
}

/** 有料記事を除いた記事データ。どの表示モードにも出さない（件数・トレンド語も含めて） */
export function withoutPaywall<T extends FeedData>(data: T): T {
    const free = { ...data };
    for (const { key } of SOURCES) {
        free[key] = data[key]?.filter((item: NewsItem) => !getArticleMeta(item).paywall.isPaywall) as T[typeof key];
    }
    return free;
}
