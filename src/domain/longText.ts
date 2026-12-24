/** 折りたたんだときに見せる行数 (docs/specs/follow-up/quality.md VIEW05)。 */
export const COLLAPSED_LINES = 6;
/** 幅の狭い端末で1行に入る全角の文字数の目安。 */
const CHARS_PER_LINE = 22;

/** 折りたたむ長さか。改行の多いメモと、1行が長いメモの両方を数える。 */
export function isLongText(text: string): boolean {
  let lines = 0;
  for (const line of text.split("\n")) {
    // 半角は全角の半分の幅として数える。
    let width = 0;
    for (const char of line) width += char.charCodeAt(0) < 0x100 ? 0.5 : 1;
    lines += Math.max(1, Math.ceil(width / CHARS_PER_LINE));
    // 1行だけはみ出すときは、押す手間のほうが大きいのでそのまま見せる。
    if (lines > COLLAPSED_LINES + 1) return true;
  }
  return false;
}
