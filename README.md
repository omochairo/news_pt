# Vantage Point — Global Market Intelligence

金融ニュースをまとめて読むためのダッシュボード（Next.js App Router / PWA）。Netlify で配信している。

## 構成

| 場所 | 役割 |
|---|---|
| `app/api/news` | 12 媒体（一覧は `lib/sources.ts`）の記事を RSS / Google News RSS / 一覧ページから取得（5 分キャッシュ） |
| `app/api/market` | ニュース画面のティッカーと、記事の下のチャート。`app/api/world-markets` と同じ取得・キャッシュから出す |
| `app/api/world-markets` | 世界の指数・為替・商品・暗号資産（Yahoo Finance）と日本国債 10 年（財務省 CSV）。1 分キャッシュ。`/24h` は 24 時間の値動き、`/history` は銘柄ごとの推移 |
| `app/api/health` | 死活監視。媒体の 0 件・相場の欠け・無くなった RSS があれば 503。`.github/workflows/health.yml` が 6 時間ごとに本番へ当てる |
| `app/api/calendar` | FOMC・ECB・日銀の会合日程を公式ページから取得（12 時間キャッシュ）。米雇用統計・CPI は手動の予定表 |
| `lib/`（サーバー） | `parser.ts` 記事の取得、`news-cache.ts` `quote-cache.ts` `jgb-cache.ts` キャッシュ、`calendar-fetch.ts` 日程の取得、`health.ts` 監視の判定 |
| `lib/`（画面） | `use-news-feed.ts` 取得と定期更新、`use-news-filter.ts` 絞り込み、`article-meta.ts` 分類・重要度・有料・関連銘柄の判定（記事ごとに 1 回）、`bookmarks.ts` `read-status.ts` `history.ts` `favorites.ts` 端末ごとの保存（localStorage） |
| `components/` | 画面（通常 / ターミナル / 2 画面表示、世界の市場） |
| `scripts/` | 手元で外部フィードを調べるための使い捨てスクリプト（アプリからは読み込まない。lint 対象外） |

キャッシュはサーバーのメモリ上に持つ。取得元への連打で BAN されないためのもので、`/api/news?refresh=true` もキャッシュが 1 分以上古いときしか効かない。

## 開発

```bash
npm ci
npm run dev          # http://localhost:3000
npm run lint
npm run typecheck
npm test             # vitest
npm run build
```

CI（`.github/workflows/ci.yml`）は PR と main への push で lint → typecheck → test → build を実行する。依存の更新は Dependabot が月 1 回 PR を出す。

## main へのマージはまとめる

Netlify の無料枠は月 300 クレジットで、**本番デプロイ（main へのマージ）1 回に 15 かかる**。使い切るとチームの全サイトが止まる（#47）。

- 確認は PR の Deploy Preview（無料）で行い、複数の PR は 1 本のブランチにまとめてから main へ 1 回で入れる。まとめた PR を「Create a merge commit」で入れると、元の PR も Merged になる
- 文書・テスト・CI の設定だけの変更は、`netlify.toml` の `ignore` でデプロイを取りやめる

## 定期メンテナンス

**米雇用統計・CPI の日程は `lib/economic-calendar.ts` の `ECONOMIC_EVENTS` に手で追加する**（BLS は機械的な取得を拒否するため）。出典はファイル冒頭のコメントにある。

切れる前に気づけるよう、`.github/workflows/calendar-expiry.yml` が毎週月曜に残り日数を確認し、45 日を切ると失敗する。手元では次で確認できる。

```bash
npm run check:calendar
```
