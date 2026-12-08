'use client';

import React, { createContext, useContext, useState } from 'react';
import { SymbolMarketData } from './market-data';
import { usePolling } from './use-polling';

const MARKET_REFRESH_MS = 60 * 1000;

interface MarketDataValue {
    ticker: SymbolMarketData[];
    related: SymbolMarketData[];
}

const MarketDataContext = createContext<MarketDataValue>({ ticker: [], related: [] });

/** 値の変わっていない銘柄は前回のオブジェクトを使い回す（Sparkline が 1 分ごとに全部描き直さないように） */
export function reuseUnchanged(prev: SymbolMarketData[], next: SymbolMarketData[]): SymbolMarketData[] {
    const bySymbol = new Map(prev.map(d => [d.symbol, d]));
    return next.map(d => {
        const old = bySymbol.get(d.symbol);
        return old && JSON.stringify(old) === JSON.stringify(d) ? old : d;
    });
}

/**
 * /api/market を1分ごとに取得し、ティッカーと各記事の Sparkline に配る（タブが裏にある間は止まる）
 */
export function MarketDataProvider({ children }: { children: React.ReactNode }) {
    const [data, setData] = useState<MarketDataValue>({ ticker: [], related: [] });

    usePolling(async () => {
        try {
            const res = await fetch('/api/market', { cache: 'no-store' });
            if (!res.ok) throw new Error('Market API failed');
            const json = await res.json();
            if (Array.isArray(json.data)) {
                setData(prev => ({
                    ticker: reuseUnchanged(prev.ticker, json.data),
                    related: reuseUnchanged(prev.related, Array.isArray(json.related) ? json.related : []),
                }));
            }
        } catch (e) {
            console.error('Market data error:', e);
        }
    }, MARKET_REFRESH_MS);

    return <MarketDataContext.Provider value={data}>{children}</MarketDataContext.Provider>;
}

export function useMarketData(): SymbolMarketData[] {
    return useContext(MarketDataContext).ticker;
}

/** 記事の下のチャート用に、world-markets の symbol で1件引く。未取得・取得失敗なら null */
export function useRelatedQuote(symbol: string): SymbolMarketData | null {
    const { related } = useContext(MarketDataContext);
    return related.find(d => d.symbol === symbol) ?? null;
}
