'use client';

import { useEffect, useEffectEvent } from 'react';

/**
 * load をすぐ 1 回呼び、以後 intervalMs ごとに呼ぶ。
 * ブラウザのタブが裏にある間は止め、表に戻ったらすぐ取り直す（見ていない間に外部 API を叩かない）。
 * load はメモ化していなくてもよい（再描画で関数が変わっても取り直さず、次の回から新しい方を呼ぶ）
 */
export function usePolling(load: () => void, intervalMs: number, enabled = true) {
    const tick = useEffectEvent(load);
    useEffect(() => {
        if (!enabled) return;
        let timer: ReturnType<typeof setInterval> | undefined;
        const start = () => {
            if (timer) return;
            tick();
            timer = setInterval(() => tick(), intervalMs);
        };
        const stop = () => {
            if (timer) clearInterval(timer);
            timer = undefined;
        };
        const onVisibility = () => (document.hidden ? stop() : start());

        if (!document.hidden) start();
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            stop();
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [intervalMs, enabled]);
}
