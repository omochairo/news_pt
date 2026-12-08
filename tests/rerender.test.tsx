// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NewsItem } from '../lib/parser';

const rendered = vi.hoisted(() => [] as string[]);
// 行が描かれるたびに 1 回呼ばれる関数を数える
vi.mock('../lib/categorizer', async importOriginal => {
    const original = await importOriginal<typeof import('../lib/categorizer')>();
    return { ...original, getCategoryConfig: (id: never) => { rendered.push(id); return original.getCategoryConfig(id); } };
});

import CompactNewsList from '../components/CompactNewsList';
import TerminalNewsGrid from '../components/TerminalNewsGrid';
import { reuseUnchanged } from '../lib/market-context';
import type { SymbolMarketData } from '../lib/market-data';
import { usePolling } from '../lib/use-polling';

type ListProps = { onBookmark: () => void; onMarkRead: () => void; readUrls: Set<string> };
const items: NewsItem[] = ['a', 'b', 'c'].map(u => ({ title: `見出し ${u}`, url: `https://x/${u}`, source: 'CNN' }));

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('一覧の再描画', () => {
    for (const [name, List] of [
        ['通常', (p: ListProps) => <CompactNewsList items={items} title="t" source="mixed" {...p} />],
        ['ターミナル', (p: ListProps) => <TerminalNewsGrid items={items} {...p} />],
    ] as const) {
        it(`${name}: 1 件を既読にしても、描き直すのはその行だけ`, () => {
            const fixed = { onBookmark: vi.fn(), onMarkRead: vi.fn() };
            const { rerender } = render(<List {...fixed} readUrls={new Set<string>()} />);
            rendered.length = 0;
            rerender(<List {...fixed} readUrls={new Set(['https://x/b'])} />);
            expect(rendered).toHaveLength(1);
        });
    }
});

describe('reuseUnchanged', () => {
    it('値の変わらない銘柄は前回のオブジェクトを返す', () => {
        const q = (symbol: string, price: string): SymbolMarketData => ({ symbol, name: symbol, price, change: '', changePercent: '', direction: 'flat', history: [1] });
        const prev = [q('A', '1'), q('B', '1')];
        const next = reuseUnchanged(prev, [q('A', '1'), q('B', '2'), q('C', '1')]);
        expect(next[0]).toBe(prev[0]);
        expect(next[1].price).toBe('2');
        expect(next).toHaveLength(3);
    });
});

describe('usePolling', () => {
    it('メモ化していない load でも再描画では取り直さず、次の回は新しい方を呼ぶ', async () => {
        vi.useFakeTimers();
        const calls: number[] = [];
        function Poller() {
            const [n, setN] = React.useState(0);
            usePolling(() => { calls.push(n); }, 1000);
            return <button onClick={() => setN(n + 1)}>{n}</button>;
        }
        render(<Poller />);
        fireEvent.click(screen.getByRole('button'));
        fireEvent.click(screen.getByRole('button'));
        expect(calls).toEqual([0]);
        act(() => { vi.advanceTimersByTime(1000); });
        expect(calls).toEqual([0, 2]);
    });

    it('タブが裏にある間は止まり、戻ったら取り直す', async () => {
        const load = vi.fn();
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
        function Poller() { usePolling(load, 60_000); return null; }
        render(<Poller />);
        hidden.mockReturnValue(true);
        document.dispatchEvent(new Event('visibilitychange'));
        expect(load).toHaveBeenCalledTimes(1);
        hidden.mockReturnValue(false);
        document.dispatchEvent(new Event('visibilitychange'));
        await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    });
});
