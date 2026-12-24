import { extractFirstUrl } from "./urlNormalize";

/**
 * 共有／コピーされたテキストから店舗情報を抽出する純関数 (docs/specs/save-flow.md)。
 *
 * これは「ユーザー自身が共有・コピーした文字列」を解析するだけで、URL 先のページを
 * 取得・スクレイピングしない（[ADR 0010](../adr/0010-no-embedded-web-search-or-remote-metadata.md) と両立）。
 *
 * 想定する代表フォーマット（食べログの「コピー」）:
 *   店名
 *   電話番号
 *   住所
 *   URL
 * 行順が違っても、電話/住所/URL はパターンで判定し、残りの先頭行を店名とする。
 */

export interface ParsedSharedText {
  name?: string;
  phone?: string;
  address?: string;
  url?: string;
}

/** 電話番号らしい行（数字・ハイフン・括弧のみで、数字が9〜11桁）。 */
export function isPhoneLine(line: string): boolean {
  if (!/^[+(（]?[\d][\d\-‐‑–—－()（）\s]+$/.test(line)) return false;
  const digits = line.replace(/\D/g, "");
  return digits.length >= 9 && digits.length <= 11;
}

/** 日本の住所らしい行（都道府県 + 市区町村郡 を含む）。 */
export function isAddressLine(line: string): boolean {
  return /[都道府県].{0,20}?[市区町村郡]/.test(line);
}

/** nomiico の共有文に付く署名と定型の文。店名として読まない (src/services/share/buildRestaurantShareText.ts)。 */
const SHARE_SIGNATURE_LINE = "nomiicoで選びました";
const SHARE_PHRASES = new Set([
  "ここどう？",
  "ここに決まったよ",
  "今度このへんどう？",
  "どこがいい？",
  SHARE_SIGNATURE_LINE,
]);

/**
 * nomiico から送られた文面なら、店の情報の段落だけを残す。冒頭の文は本人が書き換えられるため、
 * 署名があるときは「URL を含む最初の段落」を店とみなす。
 */
function withoutSharePhrases(text: string, url: string | undefined): string {
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  if (url && lines.includes(SHARE_SIGNATURE_LINE)) {
    const block = lines
      .join("\n")
      .split(/\n{2,}/)
      .find((paragraph) => paragraph.includes(url));
    if (block) return block.replace(/^[\u2460-\u2473]\s*/, "");
  }
  return lines.filter((line) => !SHARE_PHRASES.has(line)).join("\n");
}

/**
 * テキストを解析して店名・電話・住所・URL に振り分ける。
 * 判定できた項目だけ返す（該当なしは undefined）。
 */
export function parseSharedText(text: string): ParsedSharedText {
  const url = extractFirstUrl(text);
  const lines = withoutSharePhrases(text, url)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  let phone: string | undefined;
  let address: string | undefined;
  const nameCandidates: string[] = [];

  for (const line of lines) {
    if (/^https?:\/\//i.test(line) || (url && line.includes(url))) continue;
    if (!phone && isPhoneLine(line)) {
      phone = line;
      continue;
    }
    if (!address && isAddressLine(line)) {
      address = line;
      continue;
    }
    nameCandidates.push(line);
  }

  return { name: nameCandidates[0], phone, address, url };
}
