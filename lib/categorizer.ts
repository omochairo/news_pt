import { normalizeText } from './text';

/**
 * キーワードベースのニュースカテゴリ自動分類
 */

export type NewsCategory = 'all' | 'fx' | 'stocks' | 'bonds' | 'commodities' | 'crypto' | 'economy';

export interface CategoryConfig {
    id: NewsCategory;
    label: string;
    labelEn: string;
    icon: string;
    keywords: string[];
}

export const CATEGORIES: CategoryConfig[] = [
    {
        id: 'all',
        label: 'すべて',
        labelEn: 'ALL',
        icon: '📰',
        keywords: [],
    },
    {
        id: 'fx',
        label: '為替・FX',
        labelEn: 'FX',
        icon: '💱',
        keywords: [
            '円', 'ドル', 'ユーロ', 'ポンド', '為替', 'FX', 'forex',
            'USD', 'JPY', 'EUR', 'GBP', 'AUD', 'CHF', 'CAD', 'NZD',
            // スラッシュ無しの通貨ペア表記（語境界つき照合だと USD・JPY に分解して当たらない）
            'USDJPY', 'EURJPY', 'GBPJPY', 'AUDJPY', 'EURUSD', 'GBPUSD', 'AUDUSD',
            'yen', 'dollar', 'euro', 'pound', 'currency', 'exchange rate',
            '通貨', '外国為替', '円安', '円高', 'ドル高', 'ドル安',
        ],
    },
    {
        id: 'stocks',
        label: '株式',
        labelEn: 'STOCKS',
        icon: '📈',
        keywords: [
            '株', '日経', 'TOPIX', 'S&P', 'ダウ', 'ナスダック', 'NASDAQ',
            '上場', 'IPO', '決算', '増収', '減収', '買収', 'M&A',
            '株価', '株式', '相場', 'stock', 'equity', 'share',
            'NYSE', 'earnings', '配当', 'dividend', '自社株買い',
            'Dow', 'Russell', 'hang seng', '恒生', 'DAX', 'FTSE',
        ],
    },
    {
        id: 'bonds',
        label: '債券・金利',
        labelEn: 'BONDS',
        icon: '🏛️',
        keywords: [
            '国債', '金利', '利回り', '債券', 'bond', 'yield', 'treasury',
            '利上げ', '利下げ', 'FRB', 'Fed', 'ECB', '日銀', 'BOJ',
            '中央銀行', '中銀', '連銀', '金融政策', 'monetary policy', 'interest rate',
            'FOMC', '量的緩和', 'QE', 'QT', '政策金利', 'rate hike',
            'rate cut', 'イールドカーブ', 'YCC',
        ],
    },
    {
        id: 'commodities',
        label: 'コモディティ',
        labelEn: 'CMDTY',
        icon: '🛢️',
        keywords: [
            '原油', '石油', 'oil', 'crude', '金', 'gold', '銀', 'silver',
            '天然ガス', 'natural gas', 'OPEC', 'WTI', 'Brent',
            '商品先物', 'commodity', '鉄鉱石', '銅', 'copper',
            'コモディティ', '穀物', '小麦', '大豆', 'wheat', 'corn',
        ],
    },
    {
        id: 'crypto',
        label: '暗号資産',
        labelEn: 'CRYPTO',
        icon: '₿',
        keywords: [
            'ビットコイン', 'Bitcoin', 'BTC', 'イーサリアム', 'Ethereum', 'ETH',
            '暗号資産', '仮想通貨', 'crypto', 'blockchain', 'ブロックチェーン',
            'DeFi', 'NFT', 'Web3', 'リップル', 'XRP', 'ソラナ', 'SOL',
            'ステーブルコイン', '暗号通貨', 'デジタル資産', 'token',
        ],
    },
    {
        id: 'economy',
        label: '経済指標',
        labelEn: 'ECON',
        icon: '📊',
        keywords: [
            'GDP', 'CPI', 'インフレ', 'デフレ', '雇用統計', '失業率',
            'PMI', 'ISM', '消費者物価', '生産者物価', '景気',
            '経済成長', '貿易収支', '貿易赤字', '貿易黒字', '経常収支', 'inflation', 'deflation',
            '小売売上', '鉄鋼生産', '住宅着工', '消費者信頼感',
            'payroll', 'employment', 'recession', '景気後退',
        ],
    },
];

/**
 * 別の語の一部に当たりやすい日本語のキーワードは、当てる形を決めておく。
 * 「金」「銀」は和解金・金正恩・豪中銀・地銀など当たる語が多すぎるので、除外ではなく、
 * 「金価格」「NY金」のような決まった形と、見出しの中で独立した「金、」「金が」だけに当てる
 */
const AMBIGUOUS_KEYWORDS: Record<string, RegExp> = {
    '金': /(?:(?<![一-龠々])|純)金(?:価格|相場|先物|地金|現物|建値|ETF|鉱山|市場|需要|投資|小売|高騰|急騰|急落|続伸|続落|反発|反落)|(?:NY|COMEX|東京|大阪|上海|ロンドン|スポット|国内|国際|産|有事の)金(?![融利庫額属曜メ])|(?:^|[\s、。「【・:】])金(?:$|[\s、。」】・:]|[はにもと]|が(?![なか]|足り)|の(?:小売|価格|需要|先物|現物|輸入|密輸))/,
    '銀': /(?:(?<![一-龠々])|純)銀(?:価格|相場|先物|地金|現物|建値|ETF|鉱山|需要|投資|高騰|急騰|急落|続伸|続落|反発|反落)|(?:NY|COMEX|東京|ロンドン|スポット|国際)銀(?![行座])|(?:^|[\s、。「【・:】]|金[と・])銀(?:$|[\s、。」】・:]|[はにもとが]|の(?:価格|需要|先物|現物))/,
    // 図形の円（楕円曲線暗号など）、「円滑」「円満」、株価指数先物の「円建て」
    '円': /(?<![楕半])円(?![曲周形滑満卓熟錐柱盤陣建])/,
    // 「ハードル」「アイドル」「ドルビー」
    'ドル': /(?<![ァ-ヴー])ドル(?!ビー|チェ|フィン|トムント)|(?:カナダ|ユーロ|ポンド|シンガポール|ランド|オーストラリア|オージー|アメリカ)ドル/,
    // ユーロ圏の景気・債券、ユーロ・ストックス（株価指数）
    'ユーロ': /ユーロ(?!圏|・?ストックス|ネクスト|スター|ビジョン)/,
    '通貨': /(?<!仮想|暗号|デジタル)通貨/,
    // 「円相場」「原油相場」は株の話ではない
    '相場': /(?<!円|ドル|ユーロ|ポンド|元|為替|外為|通貨|原油|石油|金|銀|銅|商品|穀物|コイン|資産)相場/,
    // 日銀グランプリは学生の論文コンテスト
    '日銀': /日銀(?!グランプリ)/,
};

// 金額の「円・ドル」は通貨の話ではない（「含み損320億ドル」「388円高」「100ポンド」）。「1ドル=160円」の「1ドル」は残す
const AMOUNT = /(?!(?<![\d.])1(?:米|豪|カナダ|NZ)?(?:ドル|ユーロ|ポンド)\s*(?:=|あたり|当たり)?\s*約?\d)[\d兆億万千百十数][\d.,兆億万千百十]*(?:米|豪|加|香港|カナダ|シンガポール|台湾|NZ)?(?:円|ドル|ユーロ|ポンド)/g;

/** 同点のときに優先する順。通貨名は他の話題の見出しにも出やすいので、暗号資産・株・商品より後にする */
const TIE_BREAK: NewsCategory[] = ['crypto', 'stocks', 'commodities', 'fx', 'bonds', 'economy'];

const keywordRegexCache = new Map<string, RegExp>();

/**
 * 見出しにキーワードが含まれるか。英字のキーワードは語の途中に当たらないようにする
 * （「Boeing」の BOE、「offered」の Fed、「solar」の SOL など）。
 * 英字は語頭が英数字でないこと、4 文字以下の略語は語末に英字が続かないこと（複数形の s は許す。S&P500 のように数字は続いてよい）を条件にする。
 * 日本語のキーワードは部分一致（AMBIGUOUS_KEYWORDS の語だけ形を見る）。見出しは normalizeText をかけてから渡す
 */
export function includesKeyword(text: string, keyword: string, ignoreCase = true): boolean {
    const special = AMBIGUOUS_KEYWORDS[keyword];
    if (special) return special.test(text);
    if (!/^[\x21-\x7e]+$/.test(keyword)) {
        return ignoreCase ? text.toLowerCase().includes(keyword.toLowerCase()) : text.includes(keyword);
    }
    const cacheKey = `${ignoreCase ? 'i' : 's'}:${keyword}`;
    let re = keywordRegexCache.get(cacheKey);
    if (!re) {
        const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const tail = keyword.length <= 4 ? "(?:'?s)?(?![A-Za-z])" : '';
        re = new RegExp(`(?<![A-Za-z0-9])${escaped}${tail}`, ignoreCase ? 'i' : '');
        keywordRegexCache.set(cacheKey, re);
    }
    return re.test(text);
}

/**
 * 記事タイトルからカテゴリを自動判定する
 * 複数カテゴリに該当する場合は、最もマッチ数が多いカテゴリを返す（同点は TIE_BREAK の順）
 */
export function categorizeArticle(title: string): NewsCategory {
    // どのカテゴリのキーワードにも当たらなければ 'all'（未分類）。
    // 以前は 'economy' を既定にしていたため、無関係な記事が「経済指標」タブに流れ込んでいた。
    let bestCategory: NewsCategory = 'all';
    let bestScore = 0;

    const text = normalizeText(title);
    const withoutAmounts = text.replace(AMOUNT, ' ');

    for (const id of TIE_BREAK) {
        const target = id === 'fx' ? withoutAmounts : text;
        const score = getCategoryConfig(id).keywords.filter(keyword => includesKeyword(target, keyword)).length;
        if (score > bestScore) {
            bestScore = score;
            bestCategory = id;
        }
    }

    return bestCategory;
}

/**
 * カテゴリ設定を ID で取得する
 */
export function getCategoryConfig(id: NewsCategory): CategoryConfig {
    return CATEGORIES.find(c => c.id === id) || CATEGORIES[0];
}
