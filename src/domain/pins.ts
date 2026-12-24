/**
 * カラーピンの期限と種類 (docs/specs/follow-up/pins-and-personalization.md PIN01〜PIN04)。
 * 期限は選んだときに具体的な日時へ直して保存し、読むたびに現在時刻と比べる。
 */

export const PIN_COLORS = ["red", "orange", "yellow", "green", "blue", "purple", "black"] as const;
export type PinColor = (typeof PIN_COLORS)[number];

export const PIN_COLOR_LABELS: Record<PinColor, string> = {
  red: "赤",
  orange: "橙",
  yellow: "黄",
  green: "緑",
  blue: "青",
  purple: "紫",
  black: "黒",
};

/** 条件や設定の中で、通常のピン留めを指す ID。種類の ID は UUID なので重ならない。 */
export const NORMAL_PIN_ID = "normal";

export interface PinType {
  id: string;
  name: string;
  color: PinColor;
  icon: string;
  sortOrder: number;
}

export const PIN_RELEASE_KINDS = [
  "manual",
  "tomorrow",
  "weekend",
  "week",
  "month",
  "visit",
  "date",
] as const;
export type PinReleaseKind = (typeof PIN_RELEASE_KINDS)[number];

export const PIN_RELEASE_LABELS: Record<PinReleaseKind, string> = {
  manual: "自分で外すまで",
  tomorrow: "明日になったら",
  weekend: "今週末まで",
  week: "1週間後",
  month: "1か月後",
  visit: "訪問したら",
  date: "日付を指定",
};

export interface PinRelease {
  kind: PinReleaseKind;
  /** 外れる日時(UTC)。この時刻から先は付いていない扱いにする。手動・訪問では未設定。 */
  expiresAt?: string;
}

/** 店に付いている色付きピン。 */
export interface RestaurantPin {
  type: PinType;
  pinnedAt: string;
  release: PinRelease;
}

/** いまのリストでピンの付いた店の数。1店に複数付くので、種類別の合計は all と一致しない。 */
export interface PinCounts {
  all: number;
  /** 種類の ID(通常ピンは NORMAL_PIN_ID)ごとの店の数。0件の種類は含まない。 */
  byPinId: Record<string, number>;
}

/** 1つのピンへの変更。release を省くと、付いているピンの期限は変えない。 */
export interface PinChange {
  pinId: string;
  pinned: boolean;
  release?: PinRelease;
}

export function isPinColor(value: unknown): value is PinColor {
  return PIN_COLORS.some((color) => color === value);
}

export function isPinActive(expiresAt: string | null | undefined, now: string): boolean {
  return !expiresAt || expiresAt > now;
}

/** 選んだ解除条件を、端末の現地時刻で具体的な日時に直す。date は指定日いっぱい残す。 */
export function resolvePinRelease(kind: PinReleaseKind, now: Date, date?: Date): PinRelease {
  const startOfDay = (base: Date, days: number) =>
    new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
  switch (kind) {
    case "manual":
    case "visit":
      return { kind };
    case "tomorrow":
      return { kind, expiresAt: startOfDay(now, 1).toISOString() };
    case "weekend":
      // 日曜が終わった月曜の始まり。月曜に選んだら翌週の月曜。
      return { kind, expiresAt: startOfDay(now, (8 - now.getDay()) % 7 || 7).toISOString() };
    case "week": {
      const at = new Date(now);
      at.setDate(at.getDate() + 7);
      return { kind, expiresAt: at.toISOString() };
    }
    case "month": {
      const at = new Date(now);
      const lastDay = new Date(now.getFullYear(), now.getMonth() + 2, 0).getDate();
      // 日を先に丸めてから月を進める(1/31 → 2/28)。
      at.setDate(1);
      at.setMonth(now.getMonth() + 1);
      at.setDate(Math.min(now.getDate(), lastDay));
      return { kind, expiresAt: at.toISOString() };
    }
    case "date":
      return { kind, expiresAt: startOfDay(date ?? now, 1).toISOString() };
  }
}

/** 「訪問したら」のピンを外す訪問か。付けた日より前の記録では外さない(現地の日付で比べる)。 */
export function isReleasedByVisit(pinnedAt: string, visitedAt: string): boolean {
  return localDay(visitedAt) >= localDay(pinnedAt);
}

function localDay(iso: string): number {
  const date = new Date(iso);
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

/** 書き出しファイルの中のピン。種類は名前で結び直すため、見た目も一緒に持つ。 */
export interface PinRecord {
  name: string;
  color: PinColor;
  icon: string;
  pinnedAt: string;
  release: PinRelease;
}

export interface PinTypeRecord {
  id: string;
  name: string;
  color: PinColor;
  icon: string;
}

export const DEFAULT_PIN_ICON = "pin";

export function toPinRecords(pins: RestaurantPin[] | undefined): PinRecord[] {
  return (pins ?? []).map(({ type, pinnedAt, release }) => ({
    name: type.name,
    color: type.color,
    icon: type.icon,
    pinnedAt,
    release,
  }));
}

/** 書き出しファイルのピンを読む。形の合わないものは除き、復元を止めない。 */
export function parsePinRecords(value: unknown): PinRecord[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const look = parsePinLook(item);
    if (!look || !isIsoDate(item.pinnedAt)) return [];
    return [{ ...look, pinnedAt: item.pinnedAt, release: parsePinRelease(item.release) }];
  });
}

export function parsePinTypeRecords(value: unknown): PinTypeRecord[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const look = parsePinLook(item);
    return look && typeof item.id === "string" ? [{ id: item.id, ...look }] : [];
  });
}

function parsePinLook(item: unknown): { name: string; color: PinColor; icon: string } | undefined {
  if (typeof item !== "object" || item === null) return undefined;
  const { name, color, icon } = item as Record<string, unknown>;
  if (typeof name !== "string" || !name.trim() || !isPinColor(color)) return undefined;
  return { name: name.trim(), color, icon: typeof icon === "string" ? icon : DEFAULT_PIN_ICON };
}

/** 期限の読めない解除条件は、勝手に外れないよう手動として扱う。 */
export function parsePinRelease(value: unknown): PinRelease {
  if (typeof value !== "object" || value === null) return { kind: "manual" };
  const { kind, expiresAt } = value as Record<string, unknown>;
  if (kind === "visit") return { kind };
  const timed = PIN_RELEASE_KINDS.find((item) => item === kind);
  return timed && isIsoDate(expiresAt)
    ? { kind: timed, expiresAt: new Date(expiresAt).toISOString() }
    : { kind: "manual" };
}

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}
