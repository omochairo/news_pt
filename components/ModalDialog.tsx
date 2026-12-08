'use client';

import React, { useEffect, useRef } from 'react';

interface ModalDialogProps {
    label: string;
    /** 画面全体を覆う <dialog> に付けるクラス（中のパネルの置き方） */
    className?: string;
    onClose: () => void;
    children: React.ReactNode;
}

/** 中の閉じるボタンの onClick。onClose を直接呼ばずに <dialog> を閉じると、開いたボタンにフォーカスが戻る */
export function closeModal(e: React.MouseEvent<HTMLElement>) {
    e.currentTarget.closest('dialog')?.close();
}

/**
 * 開いている間だけ描画するモーダル。<dialog> の showModal で、フォーカスを中に入れ、背景を Tab で触れなくし、Esc で閉じる。
 * 背景（パネルの外）を押しても閉じる
 */
export default function ModalDialog({ label, className = '', onClose, children }: ModalDialogProps) {
    const dialogRef = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (dialog && !dialog.open) dialog.showModal();
    }, []);

    return (
        <dialog
            ref={dialogRef}
            aria-label={label}
            className={`modal-dialog ${className}`}
            onClose={onClose}
            onClick={e => { if (e.target === e.currentTarget) closeModal(e); }}
        >
            {children}
        </dialog>
    );
}
