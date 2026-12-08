/**
 * 全角の英数字・記号・空白を半角に、半角カナを全角にそろえる（「ＦＯＭＣ」と「FOMC」を同じ語として扱う）。見出しの判定と検索の前にかける。
 * 全体に NFKC をかけると「①円安」が「1円安」に、「㈱」が「(株)」になって判定を誤るので、対象の文字だけにする
 */
export function normalizeText(text: string): string {
    return text.replace(/[\u3000\uFF01-\uFF5E\uFF61-\uFF9F]+/g, part => part.normalize('NFKC'));
}
