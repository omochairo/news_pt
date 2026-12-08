import { NextRequest, NextResponse } from 'next/server';
import { HISTORY_RANGES, HistoryRange, MARKETS } from '@/lib/world-markets';
import { HISTORY_TTL_MS, getMarketHistory } from '@/lib/market-history-cache';

const KNOWN = new Set(MARKETS.map(m => m.symbol));

export async function GET(request: NextRequest) {
    const symbol = request.nextUrl.searchParams.get('symbol') ?? '';
    const range = request.nextUrl.searchParams.get('range') as HistoryRange;
    // 任意の銘柄で外部へ取りに行かせない
    if (!KNOWN.has(symbol) || !HISTORY_RANGES.some(r => r.id === range)) {
        return NextResponse.json({ error: 'Unknown symbol or range' }, { status: 400 });
    }

    const history = await getMarketHistory(symbol, range);
    if (!history) return NextResponse.json({ error: 'Failed to fetch history' }, { status: 502 });
    // 取れずに前回の値を出すときは、CDN に残さない
    if (history.stale) return NextResponse.json(history.data);
    const ttl = HISTORY_TTL_MS[range];
    return NextResponse.json(history.data, { headers: { 'Cache-Control': `public, max-age=${Math.floor(ttl / 2000)}, s-maxage=${ttl / 1000}` } });
}
