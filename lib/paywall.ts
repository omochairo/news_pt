import { NewsItem } from './parser';
import { normalizeText } from './text';

export interface PaywallInfo {
    isPaywall: boolean;
    label: string;
}

// 「有料」は、記事に付いた印（「【有料】」「（有料）」「有料会員限定」）だけに当てる。
// 「一部作品を有料化」「有料道路」「有料会員が1億人」は、有料の何かを扱った普通の記事
const PAYWALL_PATTERN = /[【\[(<〈《『〔]有料(?:版|限定)?[】\])>〉》』〕]|^有料:|有料記事|有料会員向け|会員限定|購読者限定|ペイウォール|paywall|subscribers|premium/i;

/**
 * ニュース記事が有料記事・会員限定（Paywall）かどうか判定する
 */
export function checkPaywall(item: NewsItem): PaywallInfo {
    const { source, url } = item;

    // 0. 取得時に記事ページで有料と確かめた記事（東洋経済など、見出しに印が無い媒体）
    if (item.paywall) {
        return { isPaywall: true, label: '🔒 有料会員限定' };
    }

    // 1. Bloomberg 記事は全件原則有料（閲覧制限あり）
    if (source === 'Bloomberg') {
        return { isPaywall: true, label: '🔒 有料記事' };
    }

    const marked = PAYWALL_PATTERN.test(normalizeText(item.title));

    // 2. 日経新聞 (Nikkei) でキーワードまたは特定の記事パターン
    if (source === 'Nikkei') {
        if (marked) {
            return { isPaywall: true, label: '🔒 有料会員限定' };
        }
        // 日経新聞の総合・マーケット速報の一部も実質会員限定の場合が多いため判定
        if (url.includes('/article/') && !url.includes('/nkd/')) {
            return { isPaywall: true, label: '🔒 有料記事' };
        }
    }

    // 3. キーワード判定
    return marked ? { isPaywall: true, label: '🔒 有料記事' } : { isPaywall: false, label: '' };
}
