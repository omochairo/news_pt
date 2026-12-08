import type { NewsItem } from './parser';
import { categorizeArticle, type NewsCategory } from './categorizer';
import { scoreImportance, type ImportanceLevel } from './importance';
import { checkPaywall, type PaywallInfo } from './paywall';
import { detectPrimaryMarket } from './related-news';

export interface ArticleMeta {
    category: NewsCategory;
    importance: ImportanceLevel;
    paywall: PaywallInfo;
    market: string | null;
}

const cache = new WeakMap<NewsItem, ArticleMeta>();

/** 記事の分類・重要度・有料判定・関連銘柄。記事ごとに 1 回だけ計算する（絞り込みや再描画のたびに全件やり直さない） */
export function getArticleMeta(item: NewsItem): ArticleMeta {
    let meta = cache.get(item);
    if (!meta) {
        meta = {
            category: categorizeArticle(item.title),
            importance: scoreImportance(item.title),
            paywall: checkPaywall(item),
            market: detectPrimaryMarket(item.title),
        };
        cache.set(item, meta);
    }
    return meta;
}
