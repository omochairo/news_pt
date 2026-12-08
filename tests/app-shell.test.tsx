import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';

vi.mock('next/font/google', () => ({
    Inter: () => ({ className: 'inter' }),
    JetBrains_Mono: () => ({ variable: '--font-mono' }),
}));

import RootLayout, { metadata, viewport } from '../app/layout';
import MarketsPage, { metadata as marketsMetadata } from '../app/markets/page';
import WorldMarketsBoard from '../components/WorldMarketsBoard';
import { MoveAlertsWatcher } from '../components/MoveAlerts';

describe('レイアウトとページ', () => {
    it('ルートレイアウトは子要素と変動通知の監視を置き、PWA のメタ情報を持つ', () => {
        const html = RootLayout({ children: 'child' }) as ReactElement<{ lang: string; children: ReactElement<{ className: string; children: ReactElement[] }> }>;
        expect(html.props.lang).toBe('ja');
        const body = html.props.children;
        expect(body.props.className).toContain('inter');
        expect(body.props.className).toContain('--font-mono');
        const [main, watcher] = body.props.children;
        expect((main as ReactElement<{ children: string }>).props.children).toBe('child');
        expect(watcher.type).toBe(MoveAlertsWatcher);
        expect(metadata.manifest).toBe('/manifest.json');
        expect(viewport.themeColor).toBe('#0a0e14');
    });

    it('マニフェストに、インストールに要る 192px・512px のアイコンがあり、実物の大きさと合う', () => {
        const { icons } = JSON.parse(readFileSync('public/manifest.json', 'utf8')) as { icons: { src: string; sizes: string; type: string; purpose?: string }[] };
        const pngs = icons.filter(i => i.type === 'image/png');
        expect(pngs.filter(i => !i.purpose).map(i => i.sizes)).toEqual(['192x192', '512x512']);
        for (const { src, sizes } of pngs) {
            const png = readFileSync(`public${src}`);
            expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(sizes);
        }
    });

    it('/markets は世界の市場ボードを出す', () => {
        expect((MarketsPage() as ReactElement).type).toBe(WorldMarketsBoard);
        expect(marketsMetadata.title).toBe('世界の市場 | Vantage Point');
    });
});
