/** 端末の暦日で数えた日付の表示 (docs/specs/save-and-browse.md C5)。 */

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "日付不明";
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

/** 端末の暦日の差。昨日の夜から今朝までを1日と数える。日付として読めなければ undefined。 */
export function calendarDaysSince(iso: string, now: Date = new Date()): number | undefined {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  // UTC の日番号で引き、夏時間の切り替え日でも1日を正しく数える。
  const day = (value: Date) =>
    Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()) / 86_400_000;
  return Math.max(0, day(now) - day(date));
}

/** 「今日 14:32」「昨日 18:05」「3日前」。1か月より前は日付で出す。 */
export function relativeDateTime(iso: string, now: Date = new Date()): string {
  const days = calendarDaysSince(iso, now);
  if (days === undefined) return "日付不明";
  const date = new Date(iso);
  const time = `${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
  if (days === 0) return `今日 ${time}`;
  if (days === 1) return `昨日 ${time}`;
  return days <= 30 ? `${days}日前` : formatDate(iso);
}

/** 前回の訪問からの経過。訪問日が不明なら出さない。 */
export function sinceLastVisitLabel(iso: string | undefined, now: Date = new Date()): string | undefined {
  const days = iso ? calendarDaysSince(iso, now) : undefined;
  if (days === undefined) return undefined;
  return days === 0 ? "前回は今日" : `前回から${days}日`;
}
