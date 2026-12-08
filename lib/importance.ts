import { includesKeyword } from './categorizer';
import { normalizeText } from './text';

/**
 * ニュース記事の重要度スコアリング
 * タイトルのキーワードから BREAKING / HIGH / NORMAL を判定
 */

export type ImportanceLevel = 'breaking' | 'high' | 'normal';

export interface ImportanceConfig {
    level: ImportanceLevel;
    label: string;
    color: string;
    bgColor: string;
    glowColor: string;
}

export const IMPORTANCE_CONFIGS: Record<ImportanceLevel, ImportanceConfig> = {
    breaking: {
        level: 'breaking',
        label: 'BREAKING',
        color: '#ff4444',
        bgColor: 'rgba(255, 68, 68, 0.15)',
        glowColor: 'rgba(255, 68, 68, 0.4)',
    },
    high: {
        level: 'high',
        label: 'HIGH',
        color: '#ff8800',
        bgColor: 'rgba(255, 136, 0, 0.12)',
        glowColor: 'rgba(255, 136, 0, 0.3)',
    },
    normal: {
        level: 'normal',
        label: '',
        color: '',
        bgColor: '',
        glowColor: '',
    },
};

/** 速報・市場急変動を示すキーワード */
const BREAKING_KEYWORDS = [
    '暴落', '急落', '急騰', '最高値', '最安値',
    '過去最高', '史上最高', 'alert',
    '制裁', 'デフォルト', '破綻',
    '利上げ決定', '利下げ決定',
    'flash crash', 'circuit breaker', 'サーキットブレーカー',
];

const MARKET = /株価|株式|株安|株高|日経平均|TOPIX|ダウ平均|NYダウ|ナスダック|S&P|時価総額|東証|為替|円相場|ドル[・/]?円|円安|円高|金利|利回り|国債|日銀|FRB|ECB|原油|金価格|金相場|金先物|NY金|東京金|ビットコイン/i;

/** 市場と関係のない記事にも出る語は、市場が動く使われ方のときだけ速報にする */
const BREAKING_PATTERNS: { pattern: RegExp; also?: RegExp }[] = [
    // 統計の「速報値」「GDP2次速報」は、速報の印ではない
    { pattern: /(?<!次)速報(?!値)/ },
    // ロイターのコラム「Breakingviews」は速報ではない
    { pattern: /\bbreaking\b/i },
    { pattern: /緊急の?(?:利上げ|利下げ|会合|金融政策|声明|FOMC|融資|資金供給|オペ)/ },
    { pattern: /緊急|史上初/, also: MARKET },
    // 介入した・観測が出たときだけ。「介入警戒」「市場介入はパニック時のみ」「メディア介入」は除く
    { pattern: /(?:(?:為替|市場|円買い|円売り|ドル買い|ドル売り|覆面|協調|単独)|(?:日銀|財務省|通貨当局).{0,4}(?<!軍事|武力|政治|メディア))介入(?!.{0,8}(?:警戒|懸念|リスク|可能性|余地|辞さ|けん制|なら|のみ|否定|実績|額))/ },
    { pattern: /(?<!軍事|武力|政治|メディア)介入(?:を実施|実施|に踏み切|に動|した(?:もよう|模様))/ },
    { pattern: /解任/, also: /CEO|CFO|最高経営責任者|社長|会長|頭取|取締役|総裁|議長|理事|財務官|財務相|(?:財務|商務)長官/ },
    // 倒産の統計・ランキングではなく、個別の倒産
    { pattern: /(?<!企業)倒産(?!件数|危険|確率|リスク|[急増減\d])/, also: /負債|上場|大手|民事再生|会社更生|破産|法的整理/ },
    // 続いている戦争に触れただけの記事（「イラン戦争前の水準」）は除く
    { pattern: /戦争(?:に突入|突入|が?勃発|を?開始|状態|に発展|が?激化|を?宣言|が?終結)|宣戦布告/ },
];

/** 高い市場インパクトを示すキーワード */
const HIGH_KEYWORDS = [
    '日銀', 'FRB', 'Fed', 'ECB', 'BOE', 'FOMC',
    '金融政策', '利上げ', '利下げ', '政策金利',
    '決算', '業績', '買収', 'M&A', 'IPO',
    'GDP', 'CPI', '雇用統計', 'インフレ',
    '制裁', '関税', '規制', 'サミット',
    '原油', '金価格', '急上昇', '急低下',
    'リセッション', '景気後退',
];

/**
 * タイトルから重要度を判定する
 */
export function scoreImportance(title: string): ImportanceLevel {
    const text = normalizeText(title);
    if (BREAKING_KEYWORDS.some(kw => includesKeyword(text, kw))
        || BREAKING_PATTERNS.some(({ pattern, also }) => pattern.test(text) && (!also || also.test(text)))) {
        return 'breaking';
    }

    // HIGH判定（1 つでも当たれば HIGH。実データで全体の 1 割弱に収まる）
    return HIGH_KEYWORDS.some(kw => includesKeyword(text, kw)) ? 'high' : 'normal';
}
