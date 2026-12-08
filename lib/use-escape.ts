'use client';

import { useEffect, useEffectEvent } from 'react';

/** Esc キーで閉じる（<dialog> を使っていないモーダル用） */
export function useEscape(onClose: () => void) {
    const close = useEffectEvent(onClose);
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, []);
}
