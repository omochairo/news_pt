'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { NewsItem } from '@/lib/parser';
import { BOOKMARKS_STORAGE_KEY, addBookmark, removeBookmark, getBookmarks, isBookmarked as checkBookmarked, BookmarkedItem } from '@/lib/bookmarks';
import { extractTrendKeywords, TrendKeyword } from '@/lib/keywords';
import { READ_STATUS_STORAGE_KEY, getReadUrls, markAsRead } from '@/lib/read-status';
import MarketTicker from '@/components/MarketTicker';
import { MarketDataProvider } from '@/lib/market-context';
import CategoryTabs from '@/components/CategoryTabs';
import TopStory from '@/components/TopStory';
import CompactNewsList from '@/components/CompactNewsList';
import TerminalNewsGrid from '@/components/TerminalNewsGrid';
import SplitViewFeed from '@/components/SplitViewFeed';
import BookmarkList from '@/components/BookmarkList';
import SourceToggle, { ALL_SOURCES } from '@/components/SourceToggle';
import HistoryList from '@/components/HistoryList';
import EconomicCalendar from '@/components/EconomicCalendar';
import PWAInstallPrompt from '@/components/PWAInstallPrompt';
import { getDailyHistory, DailyHistory } from '@/lib/history';
import { SOURCES } from '@/lib/sources';
import { useNewsFeed } from '@/lib/use-news-feed';
import { useNewsFilter, withoutPaywall } from '@/lib/use-news-filter';

type ViewMode = 'modern' | 'terminal' | 'split';
const VIEWMODE_STORAGE_KEY = 'vantage-point-viewmode';
const UNREAD_ONLY_STORAGE_KEY = 'vantage-point-unread-only';
const HIDE_PAYWALL_STORAGE_KEY = 'vantage-point-hide-paywall';

function savePreference(key: string, value: string) {
    try {
        localStorage.setItem(key, value);
    } catch {
        // 保存できなくても表示の切り替えは効かせる
    }
}

export default function Home() {
    const { data, loading, error, reload } = useNewsFeed();
    const [bookmarks, setBookmarks] = useState<BookmarkedItem[]>([]);
    const [readUrls, setReadUrls] = useState<Set<string>>(new Set());
    const [showBookmarks, setShowBookmarks] = useState(false);
    const [showCalendar, setShowCalendar] = useState(false);
    // アーカイブを開いている間だけ持つ（数 MB になりうるので、開くまで読まない）
    const [historyData, setHistoryData] = useState<DailyHistory[] | null>(null);
    const [viewMode, setViewMode] = useState<ViewMode>('modern');
    const [unreadOnly, setUnreadOnly] = useState(false);
    const [hidePaywall, setHidePaywall] = useState(false);
    const [showScrollTop, setShowScrollTop] = useState(false);

    // サーバー描画と食い違わないよう、保存値はマウント後に読む。ブックマークと既読は別のタブでの変更にも追従する
    useEffect(() => {
        const syncBookmarks = () => setBookmarks(getBookmarks());
        const syncRead = () => setReadUrls(getReadUrls());
        // key が null なのは、別のタブで保存値がまとめて消されたとき
        const onStorage = (e: StorageEvent) => {
            if (e.key === BOOKMARKS_STORAGE_KEY || e.key === null) syncBookmarks();
            if (e.key === READ_STATUS_STORAGE_KEY || e.key === null) syncRead();
        };
        const restore = () => {
            syncBookmarks();
            syncRead();
            try {
                const savedViewMode = localStorage.getItem(VIEWMODE_STORAGE_KEY);
                if (savedViewMode === 'terminal' || savedViewMode === 'modern' || savedViewMode === 'split') {
                    setViewMode(savedViewMode);
                }
                setUnreadOnly(localStorage.getItem(UNREAD_ONLY_STORAGE_KEY) === '1');
                setHidePaywall(localStorage.getItem(HIDE_PAYWALL_STORAGE_KEY) === '1');
            } catch {
                // localStorage が使えない環境では既定値のまま
            }
        };
        restore();
        window.addEventListener('storage', onStorage);
        return () => window.removeEventListener('storage', onStorage);
    }, []);

    const toggleUnreadOnly = () => {
        savePreference(UNREAD_ONLY_STORAGE_KEY, unreadOnly ? '0' : '1');
        setUnreadOnly(!unreadOnly);
    };

    const toggleHidePaywall = () => {
        savePreference(HIDE_PAYWALL_STORAGE_KEY, hidePaywall ? '0' : '1');
        setHidePaywall(!hidePaywall);
    };

    const changeViewMode = (mode: ViewMode) => {
        savePreference(VIEWMODE_STORAGE_KEY, mode);
        setViewMode(mode);
    };

    // 下にスクロールしたら「先頭へ戻る」ボタンを出す
    useEffect(() => {
        const onScroll = () => setShowScrollTop(window.scrollY > 800);
        window.addEventListener('scroll', onScroll, { passive: true });
        return () => window.removeEventListener('scroll', onScroll);
    }, []);

    // 一覧の各行（React.memo）に渡すので、関数は作り直さない
    const handleMarkRead = useCallback((url: string) => setReadUrls(markAsRead(url)), []);
    const handleBookmark = useCallback((item: NewsItem) => {
        setBookmarks(checkBookmarked(item.url)
            ? removeBookmark(item.url)
            : addBookmark({ url: item.url, title: item.title, source: item.source }));
    }, []);
    const bookmarkedUrls = useMemo(() => new Set(bookmarks.map(b => b.url)), [bookmarks]);

    const shownData = useMemo(() => (data && hidePaywall ? withoutPaywall(data) : data), [data, hidePaywall]);
    const {
        search: searchQuery, setSearch: setSearchQuery,
        category: activeCategory, setCategory: setActiveCategory,
        sources: activeSources, toggleSource: handleSourceToggle,
        categoryCounts, items: timelineItems,
    } = useNewsFilter(shownData, { initialSources: ALL_SOURCES, hiddenUrls: unreadOnly ? readUrls : null });

    const trendKeywords: TrendKeyword[] = useMemo(
        () => extractTrendKeywords(shownData ? SOURCES.flatMap(s => shownData[s.key] || []) : [], 10),
        [shownData],
    );

    // 受け取った時刻ではなく、サーバーが取得した時刻（キャッシュが返っても「今」に見えないように）
    const lastUpdated = data ? new Date(data.updatedAt).toLocaleTimeString('ja-JP', { timeZone: 'Asia/Tokyo' }) : '';

    // トップストーリー
    const topStory = timelineItems[0] || null;
    const remainingItems = timelineItems.slice(1);

    // トレンドキーワードタップ時の切り替え
    const handleKeywordClick = (word: string) => setSearchQuery(searchQuery === word ? '' : word);

    return (
        <MarketDataProvider>
            <MarketTicker />

            <main className="container min-h-screen py-6">
                <header className="mb-5 md:mb-6 space-y-3 md:space-y-5">
                    <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 md:gap-4">
                        <div>
                            <h1 className="text-2xl md:text-5xl font-bold bg-gradient-to-r from-white via-gray-200 to-gray-500 bg-clip-text text-transparent mb-1">
                                Vantage Point
                            </h1>
                            <p className="text-[var(--text-secondary)] text-xs md:text-sm font-mono uppercase tracking-widest hidden md:block">
                                Global Market Intelligence Dashboard
                            </p>
                        </div>

                        <div className="flex items-center gap-2 md:gap-3 flex-wrap">
                            {/* View Mode Switcher */}
                            <div className="flex items-center rounded-lg p-0.5 bg-[var(--card-bg)] border border-[var(--card-border)] font-mono text-xs">
                                <button
                                    onClick={() => changeViewMode('modern')}
                                    className={`px-2.5 py-1 rounded-md transition-all ${
                                        viewMode === 'modern' ? 'bg-blue-600 text-white font-bold shadow' : 'text-gray-400 hover:text-gray-200'
                                    }`}
                                    title="モダンカード表示"
                                    aria-label="モダンカード表示"
                                >
                                    📱<span className="hidden sm:inline"> MODERN</span>
                                </button>
                                <button
                                    onClick={() => changeViewMode('terminal')}
                                    className={`px-2.5 py-1 rounded-md transition-all ${
                                        viewMode === 'terminal' ? 'bg-[#00ff66]/20 text-[#00ff66] font-bold shadow border border-[#00ff66]/40' : 'text-gray-400 hover:text-gray-200'
                                    }`}
                                    title="プロ仕様高密度ターミナル表示"
                                    aria-label="ターミナル表示"
                                >
                                    ⚡<span className="hidden sm:inline"> TERMINAL</span>
                                </button>
                                <button
                                    onClick={() => changeViewMode('split')}
                                    className={`px-2.5 py-1 rounded-md transition-all ${
                                        viewMode === 'split' ? 'bg-amber-500/20 text-amber-300 font-bold shadow border border-amber-500/40' : 'text-gray-400 hover:text-gray-200'
                                    }`}
                                    title="画面分割マルチビュー"
                                    aria-label="画面分割表示"
                                >
                                    📑<span className="hidden sm:inline"> DUAL VIEW</span>
                                </button>
                            </div>

                            {/* Economic Calendar Button */}
                            <button
                                onClick={() => setShowCalendar(true)}
                                className="px-3 py-1.5 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/30 hover:bg-amber-500/20 transition-colors font-semibold flex items-center gap-1 text-xs"
                                title="経済指標・重要イベントカレンダー"
                            >
                                <span>📅</span>
                                <span className="hidden sm:inline">経済カレンダー</span>
                            </button>

                            <Link
                                href="/markets"
                                className="header-action-btn w-auto! whitespace-nowrap text-xs px-2.5 gap-1"
                                title="世界の市場"
                                aria-label="世界の市場"
                            >
                                <span>🌐</span>
                                <span className="hidden sm:inline">世界の市場</span>
                            </Link>

                            {/* PWA Install Prompt */}
                            <PWAInstallPrompt />

                            <button
                                onClick={() => setHistoryData(getDailyHistory())}
                                className="header-action-btn"
                                title="過去の記事アーカイブ"
                                aria-label="過去の記事アーカイブ"
                            >
                                <span>🕘</span>
                            </button>

                            <button
                                onClick={() => setShowBookmarks(true)}
                                className="header-action-btn"
                                title="ブックマーク"
                                aria-label="ブックマーク"
                            >
                                <span>★</span>
                                {bookmarks.length > 0 && (
                                    <span className="bookmark-badge">{bookmarks.length}</span>
                                )}
                            </button>

                            <div className="text-right">
                                <div className="text-[9px] md:text-[10px] text-[var(--text-secondary)] uppercase tracking-wider font-mono whitespace-nowrap">LAST SYNC</div>
                                <div className="font-mono text-xs md:text-lg">{lastUpdated || '--:--:--'}</div>
                            </div>

                            <button
                                onClick={() => reload(true)}
                                disabled={loading}
                                className="header-action-btn"
                                title={lastUpdated ? `ニュースを更新（最終更新 ${lastUpdated}）` : 'ニュースを更新'}
                                aria-label="ニュースを更新"
                            >
                                <svg
                                    className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`}
                                    fill="none" viewBox="0 0 24 24" stroke="currentColor"
                                >
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                                </svg>
                            </button>
                        </div>
                    </div>

                    {error && data && (
                        <div role="status" className="text-xs text-amber-400">更新に失敗しました（前回の記事を表示中）</div>
                    )}

                    {/* Single View Mode の場合の統合フィルター */}
                    {viewMode !== 'split' && (
                        <>
                            {/* Source Toggle */}
                            <SourceToggle
                                activeSources={activeSources}
                                onToggle={handleSourceToggle}
                            />

                            {/* Search & Trend Cloud */}
                            <div className="space-y-2">
                                <div className="flex items-center gap-2">
                                <div className="relative w-full max-w-xl">
                                    <input
                                        type="text"
                                        placeholder="ヘッドラインを検索 (例: FX, 日銀, 利上げ, 為替)..."
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        className="search-input"
                                    />
                                    <div className="absolute right-4 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]">
                                        <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                                        </svg>
                                    </div>
                                </div>
                                <button
                                    onClick={toggleUnreadOnly}
                                    aria-pressed={unreadOnly}
                                    className={`flex-shrink-0 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                                        unreadOnly
                                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                                            : 'bg-[var(--card-bg)] text-gray-400 border-[var(--card-border)] hover:text-gray-200'
                                    }`}
                                    title="既読の記事を隠す"
                                >
                                    {unreadOnly ? '✓ 未読のみ' : '未読のみ'}
                                </button>
                                <button
                                    onClick={toggleHidePaywall}
                                    aria-pressed={!hidePaywall}
                                    className={`flex-shrink-0 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                                        hidePaywall
                                            ? 'bg-[var(--card-bg)] text-gray-400 border-[var(--card-border)] hover:text-gray-200 line-through'
                                            : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                                    }`}
                                    title={hidePaywall ? '有料記事を表示する' : '有料記事を隠す'}
                                >
                                    {hidePaywall ? '🔒 有料 OFF' : '🔒 有料 ON'}
                                </button>
                                </div>

                                {/* Trend Keywords Cloud */}
                                {trendKeywords.length > 0 && (
                                    <div className="flex items-center gap-1.5 flex-nowrap overflow-x-auto no-scrollbar md:flex-wrap md:overflow-visible text-xs pt-1">
                                        <span className="text-xs font-mono font-bold text-amber-400 flex items-center gap-1 mr-1 flex-shrink-0">
                                            🔥 TRENDS:
                                        </span>
                                        {trendKeywords.map((kw) => {
                                            const isSelected = searchQuery === kw.word;
                                            return (
                                                <button
                                                    key={kw.word}
                                                    onClick={() => handleKeywordClick(kw.word)}
                                                    className={`px-2.5 py-0.5 rounded-full text-xs transition-all font-mono whitespace-nowrap flex-shrink-0 ${
                                                        isSelected
                                                            ? 'bg-amber-500 text-black font-bold shadow-[0_0_8px_rgba(245,158,11,0.5)]'
                                                            : 'bg-[var(--card-bg)] text-gray-300 border border-[var(--card-border)] hover:border-amber-500/50 hover:text-amber-300'
                                                    }`}
                                                >
                                                    #{kw.word}
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            {/* Category Tabs */}
                            <CategoryTabs
                                activeCategory={activeCategory}
                                onCategoryChange={setActiveCategory}
                                counts={categoryCounts}
                            />
                        </>
                    )}
                </header>

                {/* Main content: Timeline (Switchable between Modern, Terminal, and Split) */}
                {loading && !data ? (
                    <div className="space-y-4">
                        <div className="glass-panel h-64 loading-pulse" />
                        <div className="glass-panel h-48 loading-pulse" />
                        <div className="glass-panel h-48 loading-pulse" />
                    </div>
                ) : !data ? (
                    <div role="alert" className="glass-panel px-5 py-12 text-center space-y-4">
                        <p className="text-sm text-gray-200">ニュースを取得できませんでした</p>
                        <button
                            onClick={() => reload(true)}
                            className="px-4 py-2 rounded-lg text-sm font-semibold bg-blue-600 text-white hover:bg-blue-500 transition-colors"
                        >
                            もう一度読み込む
                        </button>
                    </div>
                ) : viewMode === 'split' ? (
                    /* DUAL PANEL SPLIT VIEW MODE */
                    <SplitViewFeed
                        data={shownData}
                        onBookmark={handleBookmark}
                        bookmarkedUrls={bookmarkedUrls}
                        readUrls={readUrls}
                        onMarkRead={handleMarkRead}
                    />
                ) : viewMode === 'terminal' ? (
                    /* TERMINAL HIGH-DENSITY MODE */
                    <TerminalNewsGrid
                        items={timelineItems}
                        onBookmark={handleBookmark}
                        bookmarkedUrls={bookmarkedUrls}
                        readUrls={readUrls}
                        onMarkRead={handleMarkRead}
                    />
                ) : (
                    /* MODERN CARD MODE */
                    <div className="space-y-6">
                        {/* Top Story */}
                        {topStory && (
                            <TopStory
                                item={topStory}
                                onBookmark={handleBookmark}
                                isBookmarked={bookmarkedUrls.has(topStory.url)}
                                isRead={readUrls.has(topStory.url)}
                                onMarkRead={handleMarkRead}
                            />
                        )}

                        {/* Unified timeline list */}
                        <CompactNewsList
                            items={remainingItems}
                            title={`タイムライン — ${activeSources.size === ALL_SOURCES.length ? '全ソース' : Array.from(activeSources).join(' + ')}`}
                            source="mixed"
                            onBookmark={handleBookmark}
                            bookmarkedUrls={bookmarkedUrls}
                            readUrls={readUrls}
                            onMarkRead={handleMarkRead}
                        />
                    </div>
                )}
            </main>

            {/* 先頭へ戻る */}
            {showScrollTop && (
                <button
                    onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                    className="fixed bottom-5 right-5 z-40 w-11 h-11 rounded-full bg-[var(--card-bg)] border border-[var(--card-border)] text-gray-200 shadow-lg hover:bg-white/10 transition-colors"
                    style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
                    title="ページの先頭へ"
                    aria-label="ページの先頭へ"
                >
                    ↑
                </button>
            )}

            {/* Bookmarks Modal */}
            {showBookmarks && (
                <BookmarkList
                    bookmarks={bookmarks}
                    onUpdate={setBookmarks}
                    onClose={() => setShowBookmarks(false)}
                />
            )}

            {/* History Modal */}
            {historyData && (
                <HistoryList
                    historyData={historyData}
                    onClose={() => setHistoryData(null)}
                />
            )}

            {/* Economic Calendar Modal */}
            {showCalendar && (
                <EconomicCalendar
                    onClose={() => setShowCalendar(false)}
                />
            )}
        </MarketDataProvider>
    );
}
