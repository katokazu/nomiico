/**
 * 写真の撮影日を訪問日の候補にする (docs/specs/choice-and-visit.md V2)。
 * EXIF の「2025:12:20 18:30:11」は撮影した場所の現地時刻なので、時差の計算をせず日付だけ使う。
 * 位置情報は読まない。
 */
export function photoTakenDate(
  exif: Record<string, unknown> | null | undefined,
  now: Date = new Date(),
): string | undefined {
  const raw = exif?.DateTimeOriginal ?? exif?.DateTimeDigitized;
  const match = typeof raw === "string" ? /^(\d{4})[:/-](\d{2})[:/-](\d{2})/.exec(raw) : null;
  if (!match) return undefined;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  const valid =
    year >= 1990 &&
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day;
  // 時計が狂ったカメラの未来日は使わない。
  if (!valid || date > now) return undefined;
  return `${match[1]}-${match[2]}-${match[3]}`;
}
