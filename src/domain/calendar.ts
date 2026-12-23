/** 端末の現地日(YYYY-MM-DD)とカレンダーの計算。日付選択・訪問記録・記録タブで共用する。 */

export const WEEKDAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"];

export function toLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** その日の正午。時差や夏時間で前後の日にずれないよう、日付だけの記録は正午で持つ。 */
export function parseLocalDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) || toLocalDate(date) !== value ? null : date;
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12);
}

/** 月の日グリッド(週×7)。月初より前・月末より後はnull。 */
export function buildMonthGrid(year: number, month: number): (number | null)[][] {
  const cells: (number | null)[] = [
    ...Array.from({ length: new Date(year, month, 1).getDay() }, () => null),
    ...Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

/** その月の始まりと次の月の始まり(端末の0時)をUTC ISOで返す。 */
export function monthRange(year: number, month: number): { from: string; to: string } {
  return {
    from: new Date(year, month, 1).toISOString(),
    to: new Date(year, month + 1, 1).toISOString(),
  };
}
