import { calendarDaysSince } from "@/domain/localDate";

export { calendarDaysSince };

/** 端末の暦日で数えた日付の表示 (docs/specs/save-and-browse.md C5)。 */

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "日付未設定";
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

/** 24時間制の時刻。 */
export function formatTime(date: Date): string {
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** 「今日 14:32」「昨日 18:05」「2026/5/7（3日前）」。1か月より前は日付だけにする。 */
export function relativeDateTime(iso: string, now: Date = new Date()): string {
  const days = calendarDaysSince(iso, now);
  if (days === undefined) return formatDate(iso);
  const time = formatTime(new Date(iso));
  if (days === 0) return `今日 ${time}`;
  if (days === 1) return `昨日 ${time}`;
  return days <= 30 ? `${formatDate(iso)}（${days}日前）` : formatDate(iso);
}

/** 前回の訪問からの経過。訪問日が不明なら出さない。 */
export function sinceLastVisitLabel(iso: string | undefined, now: Date = new Date()): string | undefined {
  const days = iso ? calendarDaysSince(iso, now) : undefined;
  if (days === undefined) return undefined;
  return days === 0 ? "前回は今日" : `前回から${days}日`;
}
