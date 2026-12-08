import { describe, expect, it } from 'vitest';
import { categorizeArticle, type NewsCategory } from '../lib/categorizer';
import { filterItems } from '../lib/feed';
import { scoreImportance, type ImportanceLevel } from '../lib/importance';
import { extractTrendKeywords } from '../lib/keywords';
import { checkPaywall } from '../lib/paywall';
import { detectPrimaryMarket } from '../lib/related-news';
import type { NewsItem } from '../lib/parser';

// 実際に配信された見出しと、その近い形（Issue #68 の B1〜B4・B11・C7・C8）

const item = (title: string): NewsItem => ({ title, url: title, source: 'CNN' });

describe('カテゴリ', () => {
    it.each<[string, NewsCategory]>([
        // B1: 1 文字の「金」「銀」
        ['豪中銀総裁　来年も多くの人にとって依然として厳しい年になるだろう', 'bonds'],
        ['【速報】米・11月NY連銀1年期待インフレ率は3.5％', 'bonds'],
        ['トランプ米政権、首都建設プロジェクト費用にTikTokとの和解金充てる', 'all'],
        ['金正恩氏訪中のタイミング、フロリダG20控え重要', 'all'],
        ['田中貴金属グループの60代前半、担当室長級の年収は？', 'all'],
        ['地銀の再編が加速', 'all'],
        ['東京金融取引所が新制度', 'all'],
        ['金にかかる消費税、業者間取引では実質無税　密輸入防止へ政府・与党', 'commodities'],
        ['東京金　NY金先の続伸が支えも小幅マイナス圏', 'commodities'],
        ['商品15時45分　金、小幅続伸　米金利低下が支え　原油は4日続落', 'commodities'],
        ['金相場が最高値', 'commodities'],
        ['銀価格が急伸', 'commodities'],
        ['賃金相場が上昇', 'all'],
        ['企業の資金需要が増加', 'all'],
        ...['金の小売価格、初の1万5000円台', '有事の金、買いが集まる', 'スポット金が最高値更新', '金高騰で宝飾品が値上げ', '金が足元で急伸', '銀ETFに資金流入', '銀の需要が過去最高']
            .map((title): [string, NewsCategory] => [title, 'commodities']),
        // B2: 金額の「円」「ドル」と、図形の「円」
        ['日経平均大引け：前日比388.97円高の60012.33円', 'stocks'],
        ['東京株式（大引け）＝３８８円高、朝安後は半導体株中心に切り返し高値引け', 'stocks'],
        ['ビットコインに底抜けリスク　含み損320億ドル、保有企業が変心', 'crypto'],
        ['消費税減税で外食クーポン券、7%分の発行を支援へ　1店舗で30万円補助', 'all'],
        ['OpenAIとアンソロピック、楕円曲線暗号に弱点を発見していた＝報道', 'all'],
        ['人気アイドルの新曲', 'all'],
        ['ＮＹ金　時間外取引　３８１１ドル付近、小幅高でのもみ合い', 'commodities'],
        ['【速報】カナダ・10月貿易収支は45.5億カナダドルの黒字', 'economy'],
        ['仮想通貨の新しい税制', 'crypto'],
        ['欧州株　ユーロストックス５０先物は０．９％高、反発で取引開始へ', 'stocks'],
        // 通貨の話は従来どおり
        ['ドル円、160.42円まで弱含み 他通貨もドル安の流れ', 'fx'],
        ['外為17時　円相場、続伸　160円台半ば　対ユーロは続落', 'fx'],
        ['円は対ドルで160円台前半、根強い介入警戒とFOMC前調整－債券上昇へ', 'fx'],
        ['一時1ドル=160円台に下落', 'fx'],
        ['日経225 円安を好感', 'fx'],
        ['一時1米ドル=160円を突破', 'fx'],
        ['1ドルあたり160円を突破', 'fx'],
        ['オージードルが急伸', 'fx'],
        ['豪ドルTWI＝61.3（0.0）', 'fx'],
        ['カナダドルが上昇', 'fx'],
        // B3: 全角の英字
        ['ＯＥＣＤ　世界ＧＤＰ成長予想　２６・２７年を引き上げ', 'economy'],
        // 丸数字や「㈱」までは変えない
        ['注目ポイント：①円安の行方', 'fx'],
        ['市場の注目点：①FRBの判断', 'bonds'],
        ['㈱山田が新店舗を開業', 'all'],
    ])('%s → %s', (title, category) => {
        expect(categorizeArticle(title)).toBe(category);
    });
});

describe('重要度', () => {
    it.each<[string, ImportanceLevel]>([
        // B4: 速報ではない
        ['Breakingviews - COMMENTARY: コラム：リンクトイン、ＭＳ傘下入り10年 独立の好機到来か', 'normal'],
        ['史上初の「ストーンヘンジ挙式」実現へ、遺跡管理団体が1月から先着順で予約受付', 'normal'],
        ['【航空・鉄道24社】倒産危険度ランキング', 'normal'],
        ['米労働生産性改定値、第3四半期は4.9％上昇 速報値から上方改定', 'normal'],
        ['ＧＤＰ2次速報、7─9月期は年率0.8％減に下方修正', 'high'],
        ['11月の企業倒産15%増、14年ぶり高水準に　零細の後継者難が深刻', 'normal'],
        ['仏支援の市場介入はパニック時のみ、ＥＣＢチーフエコノミスト', 'high'],
        ['政府、為替介入の可能性に言及', 'normal'],
        ['財務省、為替介入の実績を公表', 'normal'],
        ['財務省のメディア介入', 'normal'],
        ['サッカー代表監督を解任', 'normal'],
        ['緊急搬送された男性が回復', 'normal'],
        ['中国原油輸入、11月はイラン戦争前の水準まで回復 国内在庫増', 'high'],
        ['学生向けコンテスト「第22回　日銀グランプリ」決勝大会の結果について', 'normal'],
        // 速報
        ['Breaking: Fed cuts rates', 'breaking'],
        ['【速報】米・週次ADP雇用統計は＋0.9万人', 'breaking'],
        ['政府・日銀が円買い介入', 'breaking'],
        ['財務省、為替介入を実施', 'breaking'],
        ...['財務省が介入したもよう、ドル円は155円台へ', '政府が市場介入、155円台に反転', '政府・日銀が介入、155円台へ', 'NY金、史上初の4000ドル突破',
            'ドル・円、史上初の170円突破', '東証、システム障害で全銘柄の売買を緊急停止', '日銀、緊急の金融政策決定会合を開催', '地方銀行、頭取を電撃解任',
            '電機メーカーが倒産、会社更生法の適用を申請', '米中貿易戦争が激化', '中東の衝突が全面戦争に発展'].map((title): [string, ImportanceLevel] => [title, 'breaking']),
        ['日経平均、史上初の7万円台', 'breaking'],
        ['FRBが緊急利下げ', 'breaking'],
        ['米大統領、FRB議長を解任', 'breaking'],
        ['住宅大手が倒産、負債1000億円', 'breaking'],
        ['両国が戦争状態に', 'breaking'],
        // B3: 全角の英字
        ['午前のドルは160円前半、米ＦＯＭＣ・ＣＰＩ待ちで小動き', 'high'],
    ])('%s → %s', (title, level) => {
        expect(scoreImportance(title)).toBe(level);
    });
});

describe('記事の下のチャート', () => {
    it.each<[string, string | null]>([
        // C8: 関係のない銘柄を出さない
        ['S&P Global Ratings、仏国債の見通しを変更', null],
        ['Ｓ＆Ｐ、米自動車大手を格下げ', null],
        ['S&P500が反発', '^GSPC'],
        ['S&P、3日続伸', '^GSPC'],
        ['アマゾン川の水位が過去最低', null],
        ['アマゾンの熱帯雨林で火災', null],
        ['アマゾン、物流拠点を増設', '^NYFANG'],
        ['美尻フェスタや心肺蘇生法ディスコで｢売上107%増｣', null],
        ['チャットアプリのディスコードが上場申請', null],
        ...['ディスコが急伸、受注好調', 'ディスコ　今期営業益20%増へ', 'ディスコ【6146】、今期経常を15%上方修正', 'ディスコの決算が市場予想上回る', 'ディスコが開示した出荷額']
            .map((title): [string, string] => [title, '^SOX']),
        ['独ＤＡＸ４０が最高値', '^GDAXI'],
        ['話題株：ディスコ、東エレク', '^SOX'],
        ['100ポンドのダンベルを持ち上げる', null],
        ['ポンドが急落', 'GBPJPY=X'],
        ['1ポンド = 200円を突破', 'GBPJPY=X'],
        ['政権のメディア介入に懸念', null],
        ['軍事介入への警戒が高まる', null],
        ['介入警戒で上値重い', 'JPY=X'],
        ['財務省、介入を実施', 'JPY=X'],
        ['当局、介入辞さずと強調', 'JPY=X'],
        ['学生向けコンテスト「第22回　日銀グランプリ」', null],
        ['NY市場動向：ダウ259ドル安', null],
        ['ドル・円は下げ渋り、ユーロ・ドルは上昇一服', 'JPY=X'],
    ])('%s → %s', (title, symbol) => {
        expect(detectPrimaryMarket(title)).toBe(symbol);
    });
});

describe('有料記事の印（B11）', () => {
    it.each<[string, boolean]>([
        ['動画配信、来月から一部作品を有料化', false],
        ['有料会員が1億人を突破', false],
        ['無料と有料の違い', false],
        ['「有料道路」のETC割引を見直し', false],
        ['《有料》決算の読み方', true],
        ['有料：決算の読み方', true],
        ['有料会員向け：来週の相場展望', true],
        ['【有料】相場の読み方', true],
        ['相場の読み方（有料）', true],
        ['［有料会員限定］決算の読み方', true],
    ])('%s → %s', (title, paid) => {
        expect(checkPaywall(item(title)).isPaywall).toBe(paid);
    });
});

describe('検索（B3）', () => {
    const items = ['米ＦＯＭＣ待ちで小動き', 'FOMCの焦点', '日銀、追加の利上げへ', '日銀総裁が会見'].map(item);
    const search = (text: string) => filterItems(items, { search: text, category: 'all', hiddenUrls: null }).map(i => items.indexOf(i));

    it('全角と半角を区別しない', () => {
        expect(search('fomc')).toEqual([0, 1]);
        expect(search('ＦＯＭＣ')).toEqual([0, 1]);
    });

    it('前後の空白は無視し、空白で区切るとすべてを含む記事だけにする', () => {
        expect(search('日銀 ')).toEqual([2, 3]);
        expect(search('日銀　利上げ')).toEqual([2]);
        expect(search('　')).toEqual([0, 1, 2, 3]);
    });
});

describe('トレンド語（C7）', () => {
    it('定型の見出しの語を数えない', () => {
        const words = extractTrendKeywords([
            '前場コメント No.12 神戸鋼、ホンダ', '前場コメント No.11 ローム、牧野フ',
            '話題株ピックアップ【夕刊】（1）：東エレク', '話題株ピックアップ【夕刊】（2）：セリア',
            'レーティング日報【格上げ↑】', 'レーティング日報【格下げ↓】',
            '香港株　ハンセン指数は０．９０％高', '中国株　上海総合指数は１．０８％高',
            'ＮＹ株が反発', 'ＮＹ債券が反発',
        ].map(item)).map(k => k.word);
        for (const noise of ['コメント', 'No', '指数', '話題株', 'ピックアップ', '夕刊', 'レーティング', '日報', 'NY', '反発']) {
            expect(words).not.toContain(noise);
        }
    });

    it('全角の語は半角と同じ語として数える', () => {
        expect(extractTrendKeywords([item('ＦＯＭＣを控え'), item('FOMCの焦点')])).toContainEqual({ word: 'FOMC', count: 4 });
    });
});
