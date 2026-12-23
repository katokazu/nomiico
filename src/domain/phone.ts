/**
 * 発信できる番号だけを tel: に渡す形へ直す (docs/specs/save-and-browse.md C4)。
 * 表示は入力した原文のまま使う。番号として読めなければ undefined。
 */
export function dialablePhone(phone: string | undefined): string | undefined {
  const text = (phone ?? "")
    .normalize("NFKC")
    .replace(/^\s*(tel|電話(番号)?)\s*[:.]?\s*/i, "")
    .replace(/[‐‑–—−ー]/g, "-")
    .trim();
  // 数字と区切り以外(「予約は」や内線の英字など)が混ざるものは、誤発信を避けて渡さない。
  if (!/^\+?[\d\s().-]+$/.test(text)) return undefined;
  const digits = text.replace(/\D/g, "");
  if (digits.length < 9 || digits.length > 15) return undefined;
  return `${text.startsWith("+") ? "+" : ""}${digits}`;
}
