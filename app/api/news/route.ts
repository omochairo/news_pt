import { NextResponse } from 'next/server';
import { NEWS_SOURCES, getNews } from '@/lib/news-cache';

export async function GET(request: Request) {
    const url = new URL(request.url);
    const refresh = url.searchParams.get('refresh') === 'true';
    const result = await getNews(refresh);

    if (!result) {
        return NextResponse.json({ error: 'Failed to fetch news' }, { status: 500 });
    }
    // 全媒体が 0 件なのは取得の失敗。正常な応答として CDN に残したり、画面の記事を消したりしない
    if (NEWS_SOURCES.every(source => result.data[source].length === 0)) {
        return NextResponse.json({ error: 'No news available' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
    // 取り直しの応答は CDN に置かない（後から押した人に、その時点の取り直し結果を使い回さないように）
    if (result.cache === 'STALE-FALLBACK' || refresh) {
        return NextResponse.json(result.data, { headers: { 'Cache-Control': 'no-store', 'X-Cache': result.cache } });
    }
    return NextResponse.json(result.data, {
        headers: {
            // 欠けた媒体があるうちは、その状態を CDN に長く置かない
            'Cache-Control': result.retrySoon
                ? 'public, max-age=0, s-maxage=60'
                : 'public, max-age=300, s-maxage=300, stale-while-revalidate=600',
            // Netlify の CDN は、指定しないと ?refresh=true を区別せず、更新ボタンにも保存済みの応答を返す
            'Netlify-Vary': 'query=refresh',
            'X-Cache': result.cache,
        },
    });
}
