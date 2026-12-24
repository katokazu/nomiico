import { detectSourceType, tryNormalizeUrl } from "./urlNormalize";

/**
 * URLの名前と用途 (docs/specs/follow-up/registration-and-search.md UX09)。
 * 並び順ではなくURL自体に紐付けるので、並べ替えや途中の削除でずれない。
 */
export const URL_PURPOSES = [
  "official",
  "menu",
  "reserve",
  "map",
  "sns",
  "review",
  "other",
] as const;
export type UrlPurpose = (typeof URL_PURPOSES)[number];

export const URL_PURPOSE_LABELS: Record<UrlPurpose, string> = {
  official: "公式サイト",
  menu: "メニュー",
  reserve: "予約ページ",
  map: "地図",
  sns: "SNS",
  review: "口コミ",
  other: "その他",
};

export interface UrlLabel {
  name?: string;
  purpose?: UrlPurpose;
}

/** URL → 名前と用途。キーは入力されたままのURL。 */
export type UrlLabels = Record<string, UrlLabel>;

const SERVICE_LABELS: Partial<Record<ReturnType<typeof detectSourceType>, Required<UrlLabel>>> = {
  googlemap: { name: "Google マップ", purpose: "map" },
  instagram: { name: "Instagram", purpose: "sns" },
  tabelog: { name: "食べログ", purpose: "review" },
  line: { name: "LINE", purpose: "sns" },
};

/** ドメインだけを見た提案。サイトは読まない。 */
export function suggestUrlLabel(url: string): UrlLabel | undefined {
  return SERVICE_LABELS[detectSourceType(url)];
}

export function urlTitle(url: string, labels: UrlLabels | undefined): string | undefined {
  const label = findUrlLabel(url, labels);
  if (label?.name) return label.name;
  if (label?.purpose && label.purpose !== "other") return URL_PURPOSE_LABELS[label.purpose];
  return suggestUrlLabel(url)?.name;
}

export function findUrlLabel(url: string, labels: UrlLabels | undefined): UrlLabel | undefined {
  if (!labels) return undefined;
  if (Object.hasOwn(labels, url)) return labels[url];
  const key = tryNormalizeUrl(url);
  const found = key && Object.keys(labels).find((other) => tryNormalizeUrl(other) === key);
  return found ? labels[found] : undefined;
}

/** いまあるURLの分だけを残す。何も付いていなければ undefined。 */
export function pruneUrlLabels(
  urls: string[],
  labels: UrlLabels | undefined,
): UrlLabels | undefined {
  const entries = urls.flatMap((url): [string, UrlLabel][] => {
    const label = findUrlLabel(url, labels);
    const name = label?.name?.trim() || undefined;
    if (!name && !label?.purpose) return [];
    return [[url, { ...(name && { name }), ...(label?.purpose && { purpose: label.purpose }) }]];
  });
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

/** 保存・取り込みの値を読む。形の合わないものは捨てる。 */
export function parseUrlLabels(value: unknown): UrlLabels | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const entries = Object.entries(value).flatMap(([url, label]): [string, UrlLabel][] => {
    if (typeof label !== "object" || label === null) return [];
    const { name, purpose } = label as Record<string, unknown>;
    const parsed: UrlLabel = {
      ...(typeof name === "string" && name.trim() && { name }),
      ...(URL_PURPOSES.includes(purpose as UrlPurpose) && { purpose: purpose as UrlPurpose }),
    };
    return Object.keys(parsed).length > 0 ? [[url, parsed]] : [];
  });
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}
