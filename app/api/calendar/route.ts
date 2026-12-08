import { NextResponse } from 'next/server';
import { getCalendar } from '@/lib/calendar-cache';

export async function GET() {
    const { events, sources, failed, updatedAt } = await getCalendar();
    // 取れなかった取得元があるときは、手動の予定表が CDN に何時間も残らないよう短く持つ
    const cacheControl = failed.length > 0
        ? 'public, max-age=60, s-maxage=60'
        : 'public, max-age=3600, s-maxage=21600, stale-while-revalidate=86400';
    return NextResponse.json({ events, sources, updatedAt }, { headers: { 'Cache-Control': cacheControl } });
}
