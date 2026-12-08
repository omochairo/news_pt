/** 全角の英数字・記号を半角にそろえる（「ＦＯＭＣ」と「FOMC」を同じ語として扱う）。見出しの判定と検索の前にかける */
export function normalizeText(text: string): string {
    return text.normalize('NFKC');
}
