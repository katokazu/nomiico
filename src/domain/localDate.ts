/**
 * 端末の暦日で数えた、iso から now までの日数。昨日の夜から今朝までを1日と数える。
 * 未来は 0。日付として読めなければ undefined。
 */
export function calendarDaysSince(iso: string, now: Date = new Date()): number | undefined {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  // UTC の日番号で引き、夏時間の切り替え日でも1日を正しく数える。
  const day = (value: Date) =>
    Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()) / 86_400_000;
  return Math.max(0, day(now) - day(date));
}
