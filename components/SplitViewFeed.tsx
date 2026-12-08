'use client';

import React from 'react';
import { NewsItem, NewsSource } from '@/lib/parser';
import { FeedData } from '@/lib/feed';
import { useNewsFilter } from '@/lib/use-news-filter';
import SourceToggle, { ALL_SOURCES } from './SourceToggle';
import CategoryTabs from './CategoryTabs';
import CompactNewsList from './CompactNewsList';

interface SplitViewFeedProps {
    data: FeedData | null;
    onBookmark?: (item: NewsItem) => void;
    bookmarkedUrls?: Set<string>;
    readUrls?: Set<string>;
    /** 「未読のみ」のときの既読 URL。隠さないなら null */
    hiddenUrls?: ReadonlySet<string> | null;
    onMarkRead?: (url: string) => void;
}

interface FeedPanelProps extends SplitViewFeedProps {
    label: 'A' | 'B';
    initialSources: NewsSource[];
}

// Tailwind はクラス名を静的に拾うので、組み立てずにそのまま書く
const PANEL_STYLES = {
    A: { border: 'border-blue-500', text: 'text-blue-400', dot: 'bg-blue-500' },
    B: { border: 'border-amber-500', text: 'text-amber-400', dot: 'bg-amber-500' },
} as const;

function FeedPanel({ label, initialSources, data, onBookmark, bookmarkedUrls, readUrls, hiddenUrls, onMarkRead }: FeedPanelProps) {
    const { search, setSearch, category, setCategory, sources, toggleSource, categoryCounts, items } = useNewsFilter(data, { initialSources, hiddenUrls });
    const style = PANEL_STYLES[label];

    return (
        <div className="space-y-4">
            <div className={`glass-panel p-4 border-l-4 ${style.border} space-y-3`}>
                <div className="flex items-center justify-between">
                    <span className={`font-mono font-bold text-xs ${style.text} uppercase tracking-widest flex items-center gap-1.5`}>
                        <span className={`w-2 h-2 rounded-full ${style.dot} animate-pulse`} />
                        PANEL {label} — MONITOR
                    </span>
                    <span className="text-[10px] font-mono text-[var(--text-secondary)]">
                        {items.length} ITEMS
                    </span>
                </div>

                <SourceToggle activeSources={sources} onToggle={toggleSource} />

                <input
                    type="text"
                    placeholder={`パネル${label}を検索...`}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="search-input text-xs py-1.5"
                />

                <CategoryTabs activeCategory={category} onCategoryChange={setCategory} counts={categoryCounts} />
            </div>

            <CompactNewsList
                items={items}
                title={`パネル ${label} タイムライン`}
                source="mixed"
                onBookmark={onBookmark}
                bookmarkedUrls={bookmarkedUrls}
                readUrls={readUrls}
                onMarkRead={onMarkRead}
            />
        </div>
    );
}

export default function SplitViewFeed(props: SplitViewFeedProps) {
    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-fade-in">
            <FeedPanel {...props} label="A" initialSources={ALL_SOURCES.filter(s => s !== 'Crypto')} />
            <FeedPanel {...props} label="B" initialSources={['Crypto']} />
        </div>
    );
}
