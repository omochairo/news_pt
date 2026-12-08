import axios from 'axios';
import * as cheerio from 'cheerio';

import { compareByDateDesc } from './feed';
import type { NewsSource } from './sources';

export type { NewsSource };

export interface NewsItem {
    title: string;
    url: string;
    source: NewsSource;
    isoDate?: string;   // 配信日時（ISO 8601）。画面の時刻は lib/news-time.ts で表示のたびに作る
    paywall?: boolean;  // 記事ページで有料と確かめた（見出しから判定できない媒体用。lib/paywall.ts が使う）
}

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// 1 媒体にかける時間の合計。1 つの媒体が遅いだけで /api/news 全体が待たされないようにする
const SOURCE_BUDGET_MS = 10000;
// 後に予備や記事ページの取得が続くもの（RSS・一覧ページ）は、その分を残して切り上げる
const FIRST_STEP_TIMEOUT_MS = 6000;
const MIN_TIMEOUT_MS = 1000;

/** 持ち時間を測り始める。返した関数は残り（ミリ秒）を返す */
function startBudget(): () => number {
    const end = Date.now() + SOURCE_BUDGET_MS;
    return () => end - Date.now();
}

/** 株価・価格・為替レート・ETF・銘柄コード等のノイズパターン */
const NOISE_PATTERNS = [
    /Stock Price/i,
    /Exchange Rate/i,
    /Latest News \| Reuters/i,
    /Latest News \| Bloomberg/i,
    /\bQuote\b/i,
    /\bFund\b/i,
    /\bSubindex\b/i,
    /Futures/i,
    /YieldBOOST/i,
    /BuyWrite/i,
    /^\d{4}:/,
    /^[A-Za-z0-9._%()^/:\-\s]+$/,  // 全て英数字・記号のみ（日本語が含まれない銘柄コード等）
    /^PR TIMES/i,
    /^広告/,
    /^AD:/i,
];

function isNoisyTitle(title: string): boolean {
    if (!title || title.length < 6) return true;
    return NOISE_PATTERNS.some(pattern => pattern.test(title));
}

/**
 * 配信日時を ISO 8601 にする。日付が無い・読めない記事は取得時刻で埋めない（古い記事が「最新」として先頭に出るため）。
 * その場合は undefined で、並べ替えでは末尾に回る
 */
export function toIsoDate(pubDateStr?: string): string | undefined {
    const date = pubDateStr ? new Date(pubDateStr) : null;
    return date && !isNaN(date.getTime()) ? date.toISOString() : undefined;
}

/** http(s) 以外のスキーム（javascript: など）のリンクを弾く */
export function isSafeHttpUrl(url: string): boolean {
    try {
        const { protocol } = new URL(url);
        return protocol === 'http:' || protocol === 'https:';
    } catch {
        return false;
    }
}

/**
 * 複数の一覧の上から 1 件ずつ交互に取り、URL・見出しの重複を除いて 1 本にする。
 * つなげてから先頭 N 件で切ると、最初の一覧だけで枠が埋まり、後ろの一覧の記事が 1 件も出ない
 */
function interleave(lists: NewsItem[][]): NewsItem[] {
    const merged: NewsItem[] = [];
    const seen = new Set<string>();
    for (let row = 0; row < Math.max(0, ...lists.map(l => l.length)); row++) {
        for (const list of lists) {
            const item = list[row];
            if (!item || seen.has(item.url) || seen.has(item.title)) continue;
            seen.add(item.url).add(item.title);
            merged.push(item);
        }
    }
    return merged;
}

/**
 * RSS (RDF / RSS 2.0 / Atom) XML文字列から NewsItem[] をパースする共通ヘルパー
 */
export function parseRssXml(
    xmlData: string,
    defaultSource: NewsSource,
    titleCleaner?: (t: string) => string,
    /** 指定すると、<category> がこのどれかに当たる記事だけを残す */
    categories?: string[],
    /** 指定すると、<source>（Google News が付ける配信元の名前）がこれに当たらない記事を捨てる */
    publisher?: RegExp,
): NewsItem[] {
    const $ = cheerio.load(xmlData, { xmlMode: true });
    const news: NewsItem[] = [];

    const items = $('item, entry');

    items.each((_, el) => {
        const item = $(el);
        if (categories && !item.find('category').toArray().some(c => categories.includes($(c).text().trim()))) return;
        const publisherName = item.find('source').text().trim();
        if (publisher && publisherName && !publisher.test(publisherName)) return;
        // 改行入りの見出し（東洋経済など）を 1 行にする
        let title = item.find('title').text().trim().replace(/\s*\n\s*/g, ' ');
        if (titleCleaner) {
            title = titleCleaner(title);
        }

        // Atom は <link> が複数ある（rel="self" は配信元の URL）。記事の URL は rel が無いか "alternate" のもの
        let url = '';
        for (const link of item.find('link').toArray()) {
            const rel = $(link).attr('rel');
            if (rel && rel !== 'alternate') continue;
            url = $(link).text().trim() || $(link).attr('href') || '';
            if (url) break;
        }

        const dateStr =
            item.find('dc\\:date').text().trim() ||
            item.find('pubDate').text().trim() ||
            item.find('published').text().trim() ||
            item.find('updated').text().trim();

        if (!title || !url || !isSafeHttpUrl(url) || isNoisyTitle(title)) return;

        if (!news.some(n => n.url === url || n.title === title)) {
            news.push({
                title,
                url,
                source: defaultSource,
                isoDate: toIsoDate(dateStr),
            });
        }
    });

    return news;
}

/**
 * Google News RSS から指定されたクエリで記事を取得する共通関数。並びは Google の関連度順（新しい順ではない）。
 * 媒体名の語で検索するときは、その語に触れた他社の記事も返るので publisher で配信元を絞る
 */
async function fetchFromGoogleNewsRss(
    query: string,
    source: NewsSource,
    cleanSuffix?: string,
    extraCleaner?: (t: string) => string,
    publisher?: RegExp,
    timeout = SOURCE_BUDGET_MS,
): Promise<NewsItem[]> {
    // 持ち時間を使い切っていたら試さない（axios の timeout: 0 は無制限になる）
    if (timeout < MIN_TIMEOUT_MS) return [];
    try {
        const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=ja&gl=JP&ceid=JP:ja`;
        const response = await axios.get(rssUrl, {
            headers: { 'User-Agent': USER_AGENT },
            timeout,
        });

        // Google News の見出しは末尾が必ず「 - 媒体名」。媒体名の表記揺れ（ロイター / Reuters 等）があるので
        // 指定の媒体名で落とせなかったときは最後の区切り以降を落とす
        return parseRssXml(response.data, source, (title) => {
            let cleaned = title;
            if (cleanSuffix) {
                cleaned = title.replace(new RegExp(`\\s*[-–—]\\s*${cleanSuffix}.*$`, 'i'), '');
            }
            if (cleaned === title) {
                cleaned = title.replace(/\s+[-–—]\s+[^-–—]+$/, '');
            }
            // 媒体側のタイトルに付いている「 | ロイター」等も落とす
            cleaned = cleaned.replace(/\s*[|｜]\s*(ロイター|Reuters|ブルームバーグ|Bloomberg|CNN\.co\.jp|日本経済新聞)\s*$/i, '').trim();
            return extraCleaner ? extraCleaner(cleaned).trim() : cleaned;
        }, undefined, publisher);
    } catch (error) {
        console.error(`Google News RSS fetch failed for ${source} (${query}):`, error instanceof Error ? error.message : error);
        return [];
    }
}

/** 新しい順に並べてから件数で切る（並べずに切ると、後ろにある新しい記事が落ちる） */
function newest(items: NewsItem[], limit: number): NewsItem[] {
    return [...items].sort(compareByDateDesc).slice(0, limit);
}

/**
 * assets.wor.jp (RSS愛好会) の RDF から記事を取得する共通関数
 */
async function fetchFromWorRdf(rdfUrls: string[], source: NewsSource): Promise<NewsItem[]> {
    return fetchRssUrls(rdfUrls, source, 'WOR RDF');
}

// 直近の取得で、ドメインや URL そのものが無くなっていた RSS。同じ媒体の別の RSS が取れていると
// 件数では気づけない（CoinDesk JAPAN の移転がそうだった）ので、/api/health で知らせる
const deadFeeds = new Map<string, string>();

// RSS ごとの、最も新しい記事の配信日時。更新が止まったまま古い記事を返し続ける RSS を /api/health で知らせる
const feedNewest = new Map<string, string>();

export function getFeedNewest(): { url: string; newest: string }[] {
    return [...feedNewest].map(([url, newest]) => ({ url, newest }));
}

export function getDeadFeeds(): { url: string; reason: string }[] {
    return [...deadFeeds].map(([url, reason]) => ({ url, reason }));
}

/** 待っても直らない種類の失敗なら理由を返す（タイムアウトや 5xx は一時的なので含めない） */
function permanentFailure(error: unknown): string | null {
    const { code, response } = (error ?? {}) as { code?: string; response?: { status?: number } };
    if (code === 'ENOTFOUND') return 'ドメインが見つからない';
    if (response?.status === 404 || response?.status === 410) return `HTTP ${response.status}`;
    return null;
}

/**
 * 複数の RSS URL を並列に取得し、それぞれの新しい記事から交互に取って 1 本にする（重複は除く）。
 * 直列だと 1 本ごとのタイムアウトが URL 数だけ積み上がり、関数の実行上限を超えうる。
 */
async function fetchRssUrls(
    urls: string[],
    source: NewsSource,
    label: string,
    titleCleaner?: (t: string) => string,
    categories?: string[],
): Promise<NewsItem[]> {
    const results = await Promise.allSettled(
        urls.map(url => axios.get(url, {
            headers: { 'User-Agent': USER_AGENT },
            timeout: FIRST_STEP_TIMEOUT_MS,
        }))
    );

    const lists: NewsItem[][] = [];
    results.forEach((result, i) => {
        if (result.status === 'rejected') {
            const error = result.reason;
            console.error(`${label} fetch failed for ${urls[i]}:`, error instanceof Error ? error.message : error);
            const reason = permanentFailure(error);
            if (reason) deadFeeds.set(urls[i], reason);
            return;
        }
        deadFeeds.delete(urls[i]);
        const items = parseRssXml(result.value.data, source, titleCleaner, categories).sort(compareByDateDesc);
        if (items[0]?.isoDate) feedNewest.set(urls[i], items[0].isoDate);
        lists.push(items);
    });

    return interleave(lists);
}

const BLOOMBERG_PUBLISHER = /^(Bloomberg|ブルームバーグ)/i;
const REUTERS_PUBLISHER = /^(Reuters|ロイター)/i;
const CNN_PUBLISHER = /^CNN/i;

/**
 * Bloomberg ニュース取得 (Google News RSS 経由)
 * 「ブルームバーグ」キーワードで記事（ニュース）のみを抽出
 */
export async function fetchBloombergNews(): Promise<NewsItem[]> {
    const left = startBudget();
    const items = await fetchFromGoogleNewsRss('ブルームバーグ when:2d', 'Bloomberg', 'Bloomberg.com', undefined, BLOOMBERG_PUBLISHER, left());
    if (items.length > 0) return newest(items, 30);

    return newest(await fetchFromGoogleNewsRss('ブルームバーグ ニュース when:2d', 'Bloomberg', 'Bloomberg', undefined, BLOOMBERG_PUBLISHER, left()), 30);
}

/**
 * Reuters ニュース取得 (Google News RSS 経由)
 * 「ロイター」キーワードで記事（ニュース）のみを抽出
 */
export async function fetchReutersNews(): Promise<NewsItem[]> {
    const left = startBudget();
    const items = await fetchFromGoogleNewsRss('ロイター when:2d', 'Reuters', 'ロイター', undefined, REUTERS_PUBLISHER, left());
    if (items.length > 0) return newest(items, 30);

    return newest(await fetchFromGoogleNewsRss('ロイター ニュース when:2d', 'Reuters', 'ロイター', undefined, REUTERS_PUBLISHER, left()), 30);
}

/**
 * CNN ニュース取得。ここだけは Google の関連度順のまま切る。
 * 写真の説明文だけのページも多く配信されていて、新しい順にするとそれが記事を押し出す
 */
export async function fetchCNNNews(): Promise<NewsItem[]> {
    const left = startBudget();
    const items = await fetchFromGoogleNewsRss('site:cnn.co.jp when:2d', 'CNN', 'CNN.co.jp', undefined, undefined, left());
    if (items.length > 0) return items.slice(0, 30);

    return (await fetchFromGoogleNewsRss('CNN when:2d', 'CNN', 'CNN.co.jp', undefined, CNN_PUBLISHER, left())).slice(0, 30);
}

/**
 * 日経新聞 ニュース取得 (assets.wor.jp RSS)
 */
export async function fetchNikkeiNews(): Promise<NewsItem[]> {
    const rdfUrls = [
        'https://assets.wor.jp/rss/rdf/nikkei/markets.rdf',
        'https://assets.wor.jp/rss/rdf/nikkei/economy.rdf',
        'https://assets.wor.jp/rss/rdf/nikkei/news.rdf',
        'https://assets.wor.jp/rss/rdf/nikkei/business.rdf',
    ];
    const left = startBudget();
    const items = await fetchFromWorRdf(rdfUrls, 'Nikkei');

    // 4 本から均等に取るので、市況（markets）の記事が減りすぎないよう多めに残す
    if (items.length > 0) return items.slice(0, 60);

    return fetchFromGoogleNewsRss('site:nikkei.com when:1d', 'Nikkei', '日本経済新聞', undefined, undefined, left());
}

/**
 * みんかぶ FX ニュース取得 (assets.wor.jp RSS)
 */
export async function fetchMinkabuFXNews(): Promise<NewsItem[]> {
    const rdfUrls = [
        'https://assets.wor.jp/rss/rdf/minkabufx/statement.rdf',
        'https://assets.wor.jp/rss/rdf/minkabufx/stock.rdf',
        'https://assets.wor.jp/rss/rdf/minkabufx/commodity.rdf',
    ];
    const left = startBudget();
    const items = await fetchFromWorRdf(rdfUrls, 'MinkabuFX');

    if (items.length > 0) return items.slice(0, 30);

    return fetchFromGoogleNewsRss('みんかぶ FX when:1d', 'MinkabuFX', undefined, undefined, undefined, left());
}

/**
 * 暗号資産 (Crypto / Web3) ニュース取得 (CoinPost & NADA NEWS RSS)
 */
export async function fetchCryptoNews(): Promise<NewsItem[]> {
    const cryptoRssUrls = [
        'https://coinpost.jp/?feed=rss2',
        // 旧 CoinDesk JAPAN。2026 年に改名・移転し、coindeskjapan.com は引けなくなった
        'https://www.nadanews.com/feed/',
    ];

    const left = startBudget();
    const allItems = await fetchRssUrls(cryptoRssUrls, 'Crypto', 'Crypto RSS');

    if (allItems.length > 0) {
        return allItems.slice(0, 30);
    }

    // フォールバック: Google News RSS
    return fetchFromGoogleNewsRss('暗号資産 OR ビットコイン OR イーサリアム when:2d', 'Crypto', undefined, undefined, undefined, left());
}

// 日銀の新着情報のうち、市場に関係しない事務連絡（採用・説明会・なりすまし注意など）
const BOJ_NOISE = /募集|説明会|座談会|採用|不審|ご注意|職員/;

/**
 * 日本銀行 新着情報 (公式 RSS)。金融政策・統計・総裁の講演など一次情報
 */
export async function fetchBOJNews(): Promise<NewsItem[]> {
    const items = await fetchRssUrls(['https://www.boj.or.jp/rss/whatsnew.xml'], 'BOJ', 'BOJ RSS');
    return items.filter(item => !BOJ_NOISE.test(item.title)).slice(0, 30);
}

/**
 * 株探 (Google News RSS 経由)。個別株の材料・決算・ストップ高安
 */
export async function fetchKabutanNews(): Promise<NewsItem[]> {
    const items = await fetchFromGoogleNewsRss('site:kabutan.jp when:2d', 'Kabutan', '株探');
    return newest(items, 30);
}

/**
 * トレーダーズ・ウェブ (Google News RSS 経由)。前場・後場コメント、今日の株価材料
 */
export async function fetchTradersWebNews(): Promise<NewsItem[]> {
    // 見出しの末尾に「 | 個別記事 | ニュース」のような分類が付く
    const items = await fetchFromGoogleNewsRss('site:traders.co.jp when:3d', 'TradersWeb', 'トレーダーズ・ウェブ',
        t => t.replace(/(\s*[|｜]\s*[^|｜]{1,12})+$/, ''));
    return newest(items, 30);
}

/**
 * ザイFX！ (Google News RSS 経由)。為替の市況速報
 */
export async function fetchZaiFXNews(): Promise<NewsItem[]> {
    // 見出しの末尾に「｜FX・為替ニュース」が付く
    const items = await fetchFromGoogleNewsRss('site:zai.diamond.jp when:3d', 'ZaiFX', 'ザイFX',
        t => t.replace(/\s*[|｜]\s*FX・為替ニュース$/, ''));
    return newest(items, 30);
}

/**
 * 東洋経済オンライン (公式 RSS)。半分以上が生活・キャリアの記事なので、配信のカテゴリで経済・ビジネスに絞る
 */
export async function fetchToyoKeizaiNews(): Promise<NewsItem[]> {
    const left = startBudget();
    // 見出しの末尾に「 | 政治・経済・投資 | 東洋経済オンライン」が付く
    const items = await fetchRssUrls(['https://toyokeizai.net/list/feed/rss'], 'ToyoKeizai', 'ToyoKeizai RSS',
        t => t.replace(/\s*[|｜][^|｜]*[|｜]\s*東洋経済オンライン\s*$/, ''),
        ['政治・経済・投資', 'ビジネス']);
    // RSS にも見出しにも有料の印が無いので、記事ページの構造化データで確かめる
    return enrichFromPage(items.slice(0, 30), html => ({ paid: isNotFreeByJsonLd(html) }), left());
}

/** 構造化データ（JSON-LD）の isAccessibleForFree が false なら有料。東洋経済の有料記事のページにだけ入っている */
export function isNotFreeByJsonLd(html: string): boolean {
    return /"isAccessibleForFree"\s*:\s*"?false/i.test(html);
}

interface PageInfo {
    paid: boolean;
    published?: string;
}

// 記事 URL ごとに記事ページから読んだ情報。有料・無料も配信日時も後から変わらないので、一度確かめたら取りに行かない
const pageInfoByUrl = new Map<string, PageInfo>();
const PAGE_INFO_CACHE_MAX = 2000;

/** 記事ページか。ログイン画面やエラーページが 200 で返ることがあるので、記事の構造化データの有無で見分ける */
function isArticlePage(html: string): boolean {
    return /"@type"\s*:\s*"NewsArticle"/.test(html);
}

/**
 * 記事ページを取り、inspect の結果で paywall と（無ければ）配信日時を補う。
 * 取れなかった・記事ページでなかった記事はそのまま出し（有料の印なし）、次回の取得で確かめ直す
 */
async function enrichFromPage(items: NewsItem[], inspect: (html: string) => PageInfo, timeout: number): Promise<NewsItem[]> {
    const unknown = timeout < MIN_TIMEOUT_MS ? [] : items.filter(item => !pageInfoByUrl.has(item.url));
    const results = await Promise.allSettled(unknown.map(item => axios.get(item.url, {
        headers: { 'User-Agent': USER_AGENT },
        timeout,
        responseType: 'text',
    })));
    results.forEach((result, i) => {
        if (result.status === 'fulfilled') {
            const html = String(result.value.data);
            if (isArticlePage(html)) pageInfoByUrl.set(unknown[i].url, inspect(html));
            else console.error(`not an article page: ${unknown[i].url}`);
        } else {
            const error = result.reason;
            console.error(`article page fetch failed for ${unknown[i].url}:`, error instanceof Error ? error.message : error);
        }
    });
    // 古いものから捨てる（Map は挿入順）
    while (pageInfoByUrl.size > PAGE_INFO_CACHE_MAX) pageInfoByUrl.delete(pageInfoByUrl.keys().next().value as string);

    return items.map(item => {
        const info = pageInfoByUrl.get(item.url);
        if (!info) return item;
        let next = item;
        if (info.paid) next = { ...next, paywall: true };
        if (!next.isoDate && info.published) next = { ...next, isoDate: toIsoDate(info.published) };
        return next;
    });
}

// 市況に近いテーマの一覧ページ。一覧には直リンクと有料の鍵マークが出る（日時は出ない）
const DIAMOND_THEMES = ['銀行・証券・金融', '予測・分析', 'マネー・投資'];
// テーマの一覧には数週間前の記事も残っているので、これより古い記事は出さない
const DIAMOND_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** ダイヤモンドの記事ページ: 有料会員限定なら記事種別の meta が GOLD（無料は NORMAL）。配信日時は JSON-LD の datePublished */
export function inspectDiamondPage(html: string): PageInfo {
    return {
        paid: /dia-articletype"\s+content="GOLD"/.test(html),
        published: html.match(/"datePublished"\s*:\s*"([^"]+)"/)?.[1],
    };
}

/** ダイヤモンドのテーマ一覧ページから記事を拾う。見出しに after-icon-gold が付いていれば有料会員限定 */
export function parseDiamondList(html: string): NewsItem[] {
    const $ = cheerio.load(html);
    const items: NewsItem[] = [];
    $('a.u-text-link[href^="/articles/-/"]').each((_, el) => {
        const a = $(el);
        const url = `https://diamond.jp${a.attr('href')}`;
        const title = a.text().trim().replace(/\s+/g, ' ');
        if (isNoisyTitle(title) || items.some(n => n.url === url)) return;
        const paid = a.find('.after-icon-gold').length > 0;
        items.push({ title, url, source: 'Diamond', ...(paid ? { paywall: true } : {}) });
    });
    return items;
}

/**
 * ダイヤモンド・オンライン。公式 RSS は自己啓発の連載が大半なので、市況に近いテーマの一覧ページから拾い、
 * 記事ページで配信日時と有料かどうかを確かめる。一覧が取れないときは Google News（有料の判定なし）に切り替える
 */
export async function fetchDiamondNews(now: Date = new Date()): Promise<NewsItem[]> {
    const left = startBudget();
    const results = await Promise.allSettled(DIAMOND_THEMES.map(theme =>
        axios.get(`https://diamond.jp/list/theme/${encodeURIComponent(theme)}`, {
            headers: { 'User-Agent': USER_AGENT },
            timeout: FIRST_STEP_TIMEOUT_MS,
            responseType: 'text',
        })));
    const lists: NewsItem[][] = [];
    results.forEach((result, i) => {
        if (result.status === 'rejected') {
            const error = result.reason;
            console.error(`Diamond list fetch failed for ${DIAMOND_THEMES[i]}:`, error instanceof Error ? error.message : error);
            return;
        }
        lists.push(parseDiamondList(String(result.value.data)));
    });
    // どの一覧も新しい順なので、上から 1 件ずつ交互に取る。つなげて先頭 30 件にすると、
    // 最初のテーマの数週間前の記事で枠が埋まり、後ろのテーマの新しい記事が入らない
    const listed = interleave(lists);

    if (listed.length > 0) {
        const items = await enrichFromPage(listed.slice(0, 30), inspectDiamondPage, left());
        return items.filter(item => !item.isoDate || now.getTime() - new Date(item.isoDate).getTime() <= DIAMOND_MAX_AGE_MS);
    }

    const items = await fetchFromGoogleNewsRss(
        'site:diamond.jp -site:zai.diamond.jp (株価 OR 株式 OR 金利 OR 円安 OR 円高 OR 決算 OR 日銀 OR 景気 OR 物価 OR 為替 OR 投資) when:3d',
        'Diamond', 'ダイヤモンド・オンライン', undefined, undefined, left());
    return items.slice(0, 30);
}
