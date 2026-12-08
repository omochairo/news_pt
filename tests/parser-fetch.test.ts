import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('axios', () => ({ default: { get: vi.fn() } }));
import axios from 'axios';
import {
    fetchBloombergNews,
    fetchBOJNews,
    fetchCNNNews,
    fetchDiamondNews,
    fetchKabutanNews,
    fetchToyoKeizaiNews,
    fetchTradersWebNews,
    fetchZaiFXNews,
    getDeadFeeds,
    getFeedNewest,
    inspectDiamondPage,
    isNotFreeByJsonLd,
    fetchCryptoNews,
    fetchMinkabuFXNews,
    fetchNikkeiNews,
    fetchReutersNews,
} from '../lib/parser';

const get = vi.mocked(axios.get);

function rss(items: { title: string; link: string; date?: string; source?: string }[]): string {
    return `<?xml version="1.0"?><rss><channel>${items.map(i =>
        `<item><title>${i.title}</title><link>${i.link}</link>${i.date ? `<pubDate>${i.date}</pubDate>` : ''}${i.source ? `<source url="https://example.com">${i.source}</source>` : ''}</item>`,
    ).join('')}</channel></rss>`;
}

/** URL ごとの応答を決める。関数が null を返したら失敗させる */
function respond(handler: (url: string) => string | null) {
    get.mockImplementation(async (url: string) => {
        const body = handler(url);
        if (body === null) throw new Error(`blocked: ${url}`);
        return { data: body };
    });
}

const many = (prefix: string, n: number) =>
    Array.from({ length: n }, (_, i) => ({ title: `${prefix} 記事${i}`, link: `https://example.com/${prefix}/${i}`, date: 'Wed, 01 Oct 2026 01:00:00 GMT' }));

beforeEach(() => {
    get.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('Google News 経由の媒体', () => {
    it('Reuters: 見出し末尾の媒体名を落とし、30 件までにする', async () => {
        respond(() => rss([
            { title: '日銀が金融政策決定会合 - ロイター', link: 'https://jp.reuters.com/a', date: 'Wed, 01 Oct 2026 03:00:00 GMT' },
            { title: '東京外為市場の円相場 | ロイター - Reuters', link: 'https://jp.reuters.com/b', date: 'Wed, 01 Oct 2026 02:00:00 GMT' },
            ...many('r', 40),
        ]));
        const items = await fetchReutersNews();
        expect(items).toHaveLength(30);
        expect(items[0]).toMatchObject({ title: '日銀が金融政策決定会合', source: 'Reuters' });
        expect(items[1].title).toBe('東京外為市場の円相場');
        expect(get.mock.calls[0][0]).toContain('news.google.com/rss/search?q=');
    });

    it('関連度順の後ろにある新しい記事も、新しい順に並べてから 30 件で切るので残る', async () => {
        const late = { title: '後ろにある最新の記事', link: 'https://example.com/late', date: 'Wed, 01 Oct 2026 09:00:00 GMT' };
        respond(() => rss([...many('xyz', 40), late]));
        for (const fetchNews of [fetchBloombergNews, fetchReutersNews, fetchKabutanNews, fetchTradersWebNews, fetchZaiFXNews]) {
            const items = await fetchNews();
            expect(items).toHaveLength(30);
            expect(items[0].url).toBe(late.link);
        }
        // CNN は写真の説明だけのページが記事を押し出すので、関連度順のまま
        expect((await fetchCNNNews())[0].url).toBe('https://example.com/xyz/0');
    });

    it('Bloomberg・Reuters: 媒体名に触れただけの他社の記事は、その媒体の記事として出さない', async () => {
        respond(() => rss([
            { title: '独AFD、州で初の政権＝ブルームバーグ - みんかぶ FX/為替', link: 'https://example.com/1', source: 'みんかぶ FX/為替' },
            { title: '日本株は続伸して始まった - Bloomberg.com', link: 'https://example.com/2', source: 'Bloomberg.com' },
            { title: '米国債利回りが上昇している - Bloomberg', link: 'https://example.com/3', source: 'Bloomberg' },
            { title: '豪中銀が金利を据え置いた - Reuters', link: 'https://example.com/4', source: 'Reuters' },
        ]));
        expect((await fetchBloombergNews()).map(i => i.url)).toEqual(['https://example.com/2', 'https://example.com/3']);
        expect((await fetchReutersNews()).map(i => i.url)).toEqual(['https://example.com/4']);
    });

    it('1 回目が 0 件なら 2 つ目のクエリで取り直す', async () => {
        let call = 0;
        respond(() => (call++ === 0 ? rss([]) : rss([{ title: 'ブルームバーグの記事 - Bloomberg', link: 'https://bloomberg.co.jp/a' }])));
        expect((await fetchBloombergNews()).map(i => i.title)).toEqual(['ブルームバーグの記事']);
        expect(get).toHaveBeenCalledTimes(2);
    });

    it('1 媒体にかける時間は、予備の取得を含めて 10 秒まで', async () => {
        vi.useFakeTimers({ now: 0, toFake: ['Date'] });
        const timeouts: number[] = [];
        // どの取得も、指定された時間いっぱい待って失敗する（並列の分は 1 回と数える）
        const spend = (steps: number[]) => get.mockImplementation(async (_url: string, config?: { timeout?: number }) => {
            const step = steps[Math.min(timeouts.length, steps.length - 1)];
            timeouts.push(config!.timeout!);
            vi.setSystemTime(Math.max(Date.now(), step));
            throw new Error('timeout');
        });
        try {
            spend([10000]);
            await fetchReutersNews();
            expect(timeouts).toEqual([10000]); // 使い切ったら予備は試さない

            timeouts.length = 0;
            vi.setSystemTime(0);
            spend([2000]);
            await fetchReutersNews();
            expect(timeouts).toEqual([10000, 8000]);

            timeouts.length = 0;
            vi.setSystemTime(0);
            spend([6000]);
            await fetchCryptoNews();
            expect(timeouts).toEqual([6000, 6000, 4000]);

            // 一覧に 5 秒かかったら、記事ページは残りの 5 秒まで
            timeouts.length = 0;
            vi.setSystemTime(0);
            get.mockImplementation(async (url: string, config?: { timeout?: number }) => {
                timeouts.push(config!.timeout!);
                if (!url.includes('/list/theme/')) throw new Error('timeout');
                vi.setSystemTime(5000);
                return { data: '<a class="u-text-link" href="/articles/-/999001">持ち時間を確かめるための記事</a>' };
            });
            expect(await fetchDiamondNews()).toHaveLength(1);
            expect(timeouts).toEqual([6000, 6000, 6000, 5000]);
        } finally {
            vi.useRealTimers();
        }
    });

    it('取得に失敗したら空（例外を外へ投げない）', async () => {
        respond(() => null);
        await expect(fetchCNNNews()).resolves.toEqual([]);
        expect(console.error).toHaveBeenCalled();
    });

    it('CNN: 1 回目で取れればそれを返す', async () => {
        respond(() => rss([{ title: '米大統領が演説した - CNN.co.jp', link: 'https://www.cnn.co.jp/a' }]));
        expect((await fetchCNNNews()).map(i => i.title)).toEqual(['米大統領が演説した']);
        expect(get).toHaveBeenCalledTimes(1);
    });

    it('CNN: 予備の検索では、他社の記事を除いて 30 件までにする', async () => {
        respond(url => rss(url.includes('site%3A') ? [] : [
            { title: 'CNN ヒーロー賞を受賞した歌手 - Billboard JAPAN', link: 'https://example.com/other', source: 'Billboard JAPAN' },
            ...Array.from({ length: 35 }, (_, i) => ({ title: `米大統領が演説した ${i}回目 - CNN.co.jp`, link: `https://example.com/cnn/${i}`, source: 'CNN.co.jp' })),
        ]));
        const items = await fetchCNNNews();
        expect(items).toHaveLength(30);
        expect(items[0]).toMatchObject({ title: '米大統領が演説した 0回目', url: 'https://example.com/cnn/0' });
    });
});

describe('RSS を直接取る媒体', () => {
    it('日経・みんかぶ: どの RDF からも均等に、それぞれの新しい記事から取る', async () => {
        const name = (url: string) => url.split('/').pop()!.replace('.rdf', '');
        // どの RDF も古い順に 30 件。番号が大きいほど新しい
        respond(url => rss(Array.from({ length: 30 }, (_, i) => ({
            title: `${name(url)} の記事 ${i}番`, link: `https://example.com/${name(url)}/${i}`, date: new Date(Date.UTC(2026, 9, 1, 0, i)).toUTCString(),
        }))));
        const count = (items: { url: string }[], feed: string) => items.filter(i => i.url.includes(`/${feed}/`)).length;
        const nikkei = await fetchNikkeiNews();
        expect(['markets', 'economy', 'news', 'business'].map(f => count(nikkei, f))).toEqual([15, 15, 15, 15]);
        expect(nikkei[0].url).toBe('https://example.com/markets/29');
        const minkabu = await fetchMinkabuFXNews();
        expect(['statement', 'stock', 'commodity'].map(f => count(minkabu, f))).toEqual([10, 10, 10]);
    });

    it('日経: 複数の RDF を並列に取り、URL・見出しの重複を除く', async () => {
        respond(url => {
            if (url.endsWith('markets.rdf')) return rss([{ title: '日経の記事そのA', link: 'https://www.nikkei.com/a' }, { title: '日経の記事そのB', link: 'https://www.nikkei.com/b' }]);
            if (url.endsWith('economy.rdf')) return rss([{ title: '日経の記事そのB', link: 'https://www.nikkei.com/b2' }, { title: '日経の記事そのC', link: 'https://www.nikkei.com/c' }]);
            if (url.endsWith('news.rdf')) return null; // 1 本落ちても残りで返す
            return rss([{ title: '日経の記事そのD', link: 'https://www.nikkei.com/a' }]);
        });
        const items = await fetchNikkeiNews();
        expect(items.map(i => i.title)).toEqual(['日経の記事そのA', '日経の記事そのB', '日経の記事そのC']);
        expect(items.every(i => i.source === 'Nikkei')).toBe(true);
    });

    it('日経・みんかぶ・暗号資産: RSS が全滅したら Google News に切り替える', async () => {
        respond(url => (url.includes('news.google.com') ? rss([{ title: '代替の記事を取得 - 日本経済新聞', link: 'https://www.nikkei.com/x' }]) : null));
        expect((await fetchNikkeiNews()).map(i => i.title)).toEqual(['代替の記事を取得']);
        expect((await fetchMinkabuFXNews()).map(i => i.source)).toEqual(['MinkabuFX']);
        expect((await fetchCryptoNews()).map(i => i.source)).toEqual(['Crypto']);
    });

    it('無くなった RSS（ドメイン消滅・404・410）を記録し、一時的な失敗は含めず、取れたら消す', async () => {
        const fail = (error: object) => get.mockImplementation(async (url: string) => {
            if (url.includes('nadanews')) throw Object.assign(new Error('x'), error);
            return { data: rss(many('crypto', 3)) };
        });
        const dead = () => getDeadFeeds().map(f => [f.url, f.reason]);
        fail({ code: 'ECONNABORTED' });
        expect(await fetchCryptoNews()).toHaveLength(3);
        expect(dead()).toEqual([]);
        fail({ code: 'ENOTFOUND' });
        await fetchCryptoNews();
        expect(dead()).toEqual([['https://www.nadanews.com/feed/', 'ドメインが見つからない']]);
        fail({ response: { status: 410 } });
        await fetchCryptoNews();
        expect(dead()).toEqual([['https://www.nadanews.com/feed/', 'HTTP 410']]);
        respond(() => rss(many('crypto', 3)));
        await fetchCryptoNews();
        expect(dead()).toEqual([]);
    });

    it('RSS ごとに、最も新しい記事の配信日時を記録する', async () => {
        respond(url => rss([
            { title: '古い方の記事です', link: `${url}/1`, date: 'Thu, 01 Oct 2026 01:00:00 GMT' },
            { title: '新しい方の記事です', link: `${url}/2`, date: url.includes('nadanews') ? 'Fri, 02 Oct 2026 01:00:00 GMT' : 'Thu, 01 Oct 2026 02:00:00 GMT' },
        ]));
        await fetchCryptoNews();
        const newest = Object.fromEntries(getFeedNewest().map(f => [f.url, f.newest]));
        expect(newest['https://www.nadanews.com/feed/']).toBe('2026-10-02T01:00:00.000Z');
        expect(newest['https://coinpost.jp/?feed=rss2']).toBe('2026-10-01T02:00:00.000Z');
    });

    it('みんかぶ 30 件・暗号資産 30 件で打ち切る', async () => {
        respond(url => rss(many(url, 20)));
        expect(await fetchMinkabuFXNews()).toHaveLength(30);
        expect(await fetchCryptoNews()).toHaveLength(30);
    });

    it('http(s) 以外の URL・空の見出しは捨てる', async () => {
        respond(() => rss([
            { title: '通る記事の見出し', link: 'https://coinpost.jp/a' },
            { title: '危ないリンクの記事', link: 'javascript:alert(1)' },
            { title: '', link: 'https://coinpost.jp/b' },
        ]));
        expect((await fetchCryptoNews()).map(i => i.title)).toEqual(['通る記事の見出し']);
    });
});

describe('追加した媒体', () => {
    it('日銀: 公式 RSS を直接取り、採用・説明会・なりすまし注意などの事務連絡を除く', async () => {
        respond(() => rss([
            { title: '金融政策決定会合における主な意見（9月17、18日開催分）', link: 'https://www.boj.or.jp/a' },
            { title: '日本銀行に関する学生向けの説明会、職員との座談会への参加募集について', link: 'https://www.boj.or.jp/b' },
            { title: '日本銀行の関与を装った不審な連絡にご注意ください', link: 'https://www.boj.or.jp/c' },
            { title: '【挨拶】植田総裁（全国証券大会）', link: 'https://www.boj.or.jp/d' },
        ]));
        const items = await fetchBOJNews();
        expect(items.map(i => i.title)).toEqual(['金融政策決定会合における主な意見（9月17、18日開催分）', '【挨拶】植田総裁（全国証券大会）']);
        expect(items[0].source).toBe('BOJ');
        expect(get.mock.calls[0][0]).toBe('https://www.boj.or.jp/rss/whatsnew.xml');
    });

    it('株探・トレーダーズ・ウェブ・ザイFX！: Google News の site: 検索で取り、見出し末尾の分類を落とす', async () => {
        respond(url => {
            if (url.includes('kabutan')) return rss([{ title: '話題株ピックアップ【夕刊】（3）：ニデック - 株探', link: 'https://kabutan.jp/a' }]);
            if (url.includes('traders')) return rss([{ title: '今日の株価材料－ファストリが大幅増配 | 個別記事 | ニュース - トレーダーズ・ウェブ', link: 'https://www.traders.co.jp/a' }]);
            return rss([{ title: '10月8日のNY為替・原油概況｜FX・為替ニュース - ザイFX！', link: 'https://zai.diamond.jp/a' }]);
        });
        expect((await fetchKabutanNews())[0]).toMatchObject({ title: '話題株ピックアップ【夕刊】（3）：ニデック', source: 'Kabutan' });
        expect((await fetchTradersWebNews())[0]).toMatchObject({ title: '今日の株価材料－ファストリが大幅増配', source: 'TradersWeb' });
        expect((await fetchZaiFXNews())[0]).toMatchObject({ title: '10月8日のNY為替・原油概況', source: 'ZaiFX' });
        expect(decodeURIComponent(get.mock.calls[0][0])).toContain('site:kabutan.jp');
    });

    it('東洋経済: 配信のカテゴリで経済・ビジネスに絞り、改行入りの見出しと末尾の分類を整える', async () => {
        const item = (title: string, category: string, n: number) =>
            `<item><title><![CDATA[\n  ${title} | ${category} | 東洋経済オンライン\n]]></title><link>https://toyokeizai.net/articles/-/${n}</link><category>${category}</category></item>`;
        respond(() => `<?xml version="1.0"?><rss><channel>${[
            item('中部鋼鈑が今期業績を下方修正した事情', '政治・経済・投資', 1),
            item('育休中の妻だけが貧しくなった', 'ライフ', 2),
            item('｢5年先のスズキ車｣の姿', 'ビジネス', 3),
            item('定番のボウリング大会はなぜなくならないのか', 'キャリア・教育', 4),
        ].join('')}</channel></rss>`);
        const items = await fetchToyoKeizaiNews();
        expect(items.map(i => i.title)).toEqual(['中部鋼鈑が今期業績を下方修正した事情', '｢5年先のスズキ車｣の姿']);
        expect(items[0].source).toBe('ToyoKeizai');
    });

    it('東洋経済: 記事ページの isAccessibleForFree が false なら有料にし、確かめた記事は次から取りに行かない', async () => {
        const feed = `<?xml version="1.0"?><rss><channel>${[101, 102, 103].map(n =>
            `<item><title>決算の分析記事${n} | ビジネス | 東洋経済オンライン</title><link>https://toyokeizai.net/articles/-/${n}</link><category>ビジネス</category></item>`,
        ).join('')}</channel></rss>`;
        respond(url => {
            if (url.endsWith('/rss')) return feed;
            if (url.endsWith('/101')) return '<script type="application/ld+json">{"@type": "NewsArticle", "isAccessibleForFree": "False"}</script>';
            if (url.endsWith('/102')) return '<script type="application/ld+json">{"@type": "NewsArticle"}</script>無料記事';
            return null; // 103 は取得失敗
        });
        const items = await fetchToyoKeizaiNews();
        expect(items.map(i => [i.title, i.paywall ?? false])).toEqual([['決算の分析記事101', true], ['決算の分析記事102', false], ['決算の分析記事103', false]]);

        // 2 回目: 101・102 は覚えているので取りに行かず、失敗した 103 だけ確かめ直す
        get.mockClear();
        await fetchToyoKeizaiNews();
        expect(get.mock.calls.map(([u]) => u)).toEqual(['https://toyokeizai.net/list/feed/rss', 'https://toyokeizai.net/articles/-/103']);
    });

    it('東洋経済: 200 で返ったログイン画面は「無料」と覚えず、次の取得で確かめ直す', async () => {
        let login = true;
        respond(url => {
            if (url.endsWith('/rss')) return '<rss><channel><item><title>決算の分析記事 | ビジネス | 東洋経済オンライン</title><link>https://toyokeizai.net/articles/-/111</link><category>ビジネス</category></item></channel></rss>';
            return login ? '<html>ログインしてください</html>' : '<script>{"@type": "NewsArticle", "isAccessibleForFree": "False"}</script>';
        });
        expect((await fetchToyoKeizaiNews())[0].paywall).toBeUndefined();
        login = false;
        expect((await fetchToyoKeizaiNews())[0].paywall).toBe(true);
    });

    it('isNotFreeByJsonLd: 有料記事の構造化データだけに当たる', () => {
        expect(isNotFreeByJsonLd('{"isAccessibleForFree": "False"}')).toBe(true);
        expect(isNotFreeByJsonLd('{"isAccessibleForFree":false}')).toBe(true);
        expect(isNotFreeByJsonLd('{"isAccessibleForFree": "True"}')).toBe(false);
        expect(isNotFreeByJsonLd('有料会員限定機能です')).toBe(false);
    });

    // ダイヤモンドのテーマ一覧ページ（実物の構造を縮めたもの）
    const diamondList = (rows: { id: number; title: string; mark?: 'gold' | 'silver' }[]) => `<div class="m-articles">${rows.map(r => `
        <article class="m-article">
          <a class="m-article__thumbnail-wrap" href="/articles/-/${r.id}"><img alt="${r.title}"></a>
          <div class="m-article__info">
            <a class="u-text-link" href="/articles/-/${r.id}"><h2 class="m-article__title${r.mark ? ` after-icon-${r.mark}` : ''}">${r.title}</h2></a>
          </div>
        </article>`).join('')}</div>`;
    const diamondPage = (type: 'GOLD' | 'NORMAL', published: string) =>
        `<meta name="cXenseParse:dia-articletype" content="${type}"><script type="application/ld+json">{"@type": "NewsArticle", "datePublished": "${published}"}</script>`;

    it('ダイヤモンド: テーマ一覧から拾い、記事ページで配信日時と有料（GOLD）を確かめ、7 日より古い記事は出さない', async () => {
        respond(url => {
            if (url.includes(encodeURIComponent('銀行・証券・金融'))) return diamondList([
                { id: 201, title: 'みずほ証券が「野村超え」宣言、提携戦略の全容', mark: 'gold' },
                { id: 202, title: '出版社が船井電機を買収した舞台裏とは', mark: 'silver' },
            ]);
            if (url.includes(encodeURIComponent('予測・分析'))) return diamondList([
                { id: 201, title: 'みずほ証券が「野村超え」宣言、提携戦略の全容', mark: 'gold' },
                { id: 203, title: '日銀の利上げ後も円安が止まらない理由', mark: undefined },
                { id: 204, title: '3 週間前の信用組合ランキング記事' },
            ]);
            if (url.includes('/list/theme/')) return null; // マネー・投資は取得失敗
            if (url.endsWith('/201')) return diamondPage('GOLD', '2026-10-07T04:55:00+09:00');
            if (url.endsWith('/202')) return diamondPage('NORMAL', '2026-10-08T10:00:00+09:00');
            if (url.endsWith('/203')) return diamondPage('GOLD', '2026-10-09T07:00:00+09:00'); // 一覧に鍵が無くても記事ページで有料
            if (url.endsWith('/204')) return diamondPage('NORMAL', '2026-09-18T07:00:00+09:00');
            return null;
        });
        const items = await fetchDiamondNews(new Date('2026-10-09T12:00:00+09:00'));
        expect(items.map(i => [i.url.replace('https://diamond.jp/articles/-/', ''), i.paywall ?? false, i.isoDate])).toEqual([
            ['201', true, '2026-10-06T19:55:00.000Z'],
            ['202', false, '2026-10-08T01:00:00.000Z'],
            ['203', true, '2026-10-08T22:00:00.000Z'],
        ]);
        expect(items[0]).toMatchObject({ title: 'みずほ証券が「野村超え」宣言、提携戦略の全容', source: 'Diamond' });
    });

    it('ダイヤモンド: 各テーマの上から交互に取り、先頭のテーマの古い記事で 30 件の枠を埋めない', async () => {
        const base: Record<string, number> = { '銀行・証券・金融': 1000, '予測・分析': 2000, 'マネー・投資': 3000 };
        respond(url => {
            const theme = Object.keys(base).find(t => url.includes(encodeURIComponent(t)));
            return theme ? diamondList(Array.from({ length: 24 }, (_, i) => ({ id: base[theme] + i, title: `${theme}の記事その${i}` }))) : null;
        });
        const ids = (await fetchDiamondNews()).map(i => Number(i.url.split('/').pop()));
        expect(ids).toHaveLength(30);
        expect(ids.slice(0, 4)).toEqual([1000, 2000, 3000, 1001]);
        expect(ids.filter(id => id >= 3000)).toHaveLength(10);
    });

    it('ダイヤモンド: 記事ページが取れなくても、一覧の鍵マークで有料にする', async () => {
        respond(url => (url.includes('/list/theme/') ? diamondList([{ id: 301, title: '地銀3行統合のワナと待ち受ける主導権争い', mark: 'gold' }]) : null));
        const [item] = await fetchDiamondNews();
        expect(item).toMatchObject({ url: 'https://diamond.jp/articles/-/301', paywall: true });
    });

    it('ダイヤモンド: 一覧が全部取れなければ、市況の語で絞った Google News 検索に切り替える', async () => {
        respond(url => (url.includes('news.google.com')
            ? rss([{ title: '絶好調ハイテク株もむしばむ金利上昇 - ダイヤモンド・オンライン', link: 'https://diamond.jp/a' }])
            : null));
        expect((await fetchDiamondNews())[0]).toMatchObject({ title: '絶好調ハイテク株もむしばむ金利上昇', source: 'Diamond' });
        const query = decodeURIComponent(get.mock.calls.map(([u]) => u).find(u => u.includes('news.google.com'))!);
        expect(query).toContain('site:diamond.jp -site:zai.diamond.jp');
        expect(query).toContain('金利');
    });

    it('inspectDiamondPage: 記事種別の meta が GOLD なら有料、配信日時は datePublished', () => {
        expect(inspectDiamondPage(diamondPage('GOLD', '2026-10-07T04:55:00+09:00'))).toEqual({ paid: true, published: '2026-10-07T04:55:00+09:00' });
        expect(inspectDiamondPage(diamondPage('NORMAL', '2026-10-07T04:55:00+09:00')).paid).toBe(false);
        // サイト共通のポップアップの文言では有料にしない
        expect(inspectDiamondPage("showPopup(tt, '有料会員限定機能です')")).toEqual({ paid: false, published: undefined });
    });
});
