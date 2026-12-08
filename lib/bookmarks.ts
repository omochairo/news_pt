/**
 * ブックマーク (後で読む) 管理
 * localStorage を使用してブラウザに保存
 */

import { NewsSource } from './parser';

export const BOOKMARKS_STORAGE_KEY = 'vantage-point-bookmarks';

export interface BookmarkedItem {
    url: string;
    title: string;
    source: NewsSource;
    savedAt: string;
}

// 保存できなかった一覧。保存できない環境で続けて追加しても、直前の追加が消えないように持っておく
let unsaved: BookmarkedItem[] | null = null;

function isBookmarkedItem(value: unknown): value is BookmarkedItem {
    const v = value as Partial<BookmarkedItem> | null;
    return !!v && typeof v === 'object' && typeof v.url === 'string' && typeof v.title === 'string';
}

/**
 * 保存済みブックマークを全件取得（形の壊れた要素は捨てる）
 */
export function getBookmarks(): BookmarkedItem[] {
    if (typeof window === 'undefined') return [];
    if (unsaved) return unsaved;
    try {
        const raw = localStorage.getItem(BOOKMARKS_STORAGE_KEY);
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.filter(isBookmarkedItem) : [];
    } catch {
        return [];
    }
}

// 容量超過・プライベートモード等で保存できなくても、開いている間の表示は続ける
function save(items: BookmarkedItem[]) {
    try {
        localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(items));
        unsaved = null;
    } catch {
        unsaved = items;
    }
}

/**
 * ブックマークを追加
 */
export function addBookmark(item: Omit<BookmarkedItem, 'savedAt'>): BookmarkedItem[] {
    const bookmarks = getBookmarks();
    if (bookmarks.some(b => b.url === item.url)) return bookmarks; // 重複防止

    const newItem: BookmarkedItem = {
        ...item,
        savedAt: new Date().toISOString(),
    };
    const updated = [newItem, ...bookmarks];
    save(updated);
    return updated;
}

/**
 * ブックマークを削除
 */
export function removeBookmark(url: string): BookmarkedItem[] {
    const bookmarks = getBookmarks().filter(b => b.url !== url);
    save(bookmarks);
    return bookmarks;
}

/**
 * 指定URLがブックマーク済みか判定
 */
export function isBookmarked(url: string): boolean {
    return getBookmarks().some(b => b.url === url);
}
