/** jsdom は <dialog> のモーダル表示を持たないので最小限を足す（フォーカスの移動は実ブラウザで確かめる） */
export function installDialog() {
    const proto: Partial<HTMLDialogElement> = HTMLDialogElement.prototype;
    if (proto.showModal) return;
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
        if (!this.hasAttribute('open')) return;
        this.removeAttribute('open');
        this.dispatchEvent(new Event('close'));
    };
}
