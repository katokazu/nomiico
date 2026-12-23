import { parseSharedText } from "./sharedTextParse";
import { extractUrls, isHttpUrl, tryNormalizeUrl, uniqueUrls } from "./urlNormalize";

/**
 * 共有シートで受け取った内容の解釈 (docs/specs/drafts.md #保存先の判定表)。
 * 外部サイトは読まず、共有された文字列だけから判断する。
 */
export interface ShareContent {
  text?: string | null;
  webUrl?: string | null;
  hasImage: boolean;
}

export interface InterpretedShare {
  urls: string[]; // 出てきた順
  memo?: string; // 受け取った本文。URLだけの行は urls と重なるので除く
  /** 店の情報が揃った共有文(店名と、住所か電話)。揃わなければ undefined で下書きにする。 */
  shop?: { name: string; address?: string; phone?: string };
}

export function interpretShare(content: ShareContent): InterpretedShare {
  const text = (content.text ?? "").trim();
  const webUrl = content.webUrl?.trim();
  const urls = uniqueUrls([
    ...(webUrl && isHttpUrl(webUrl) ? [webUrl] : []),
    ...extractUrls(text),
  ]);
  const memo = text
    .split(/\r?\n/)
    .filter((line) => !isOnlyUrl(line.trim(), urls))
    .join("\n")
    .trim();

  const parsed = parseSharedText(text);
  // 先頭行だけでは投稿文や定型文と区別できない。住所か電話を伴う形のときだけ店名と認める。
  const shop =
    urls.length > 0 && parsed.name && parsed.name.length <= 60 && (parsed.address || parsed.phone)
      ? { name: parsed.name, address: parsed.address, phone: parsed.phone }
      : undefined;
  return { urls, memo: memo || undefined, shop };
}

function isOnlyUrl(line: string, urls: string[]): boolean {
  const key = tryNormalizeUrl(line);
  return key !== undefined && urls.some((url) => url === line || tryNormalizeUrl(url) === key);
}

/** 同じ共有イベントの再配信を見分けるキー。本文そのものは残さないよう短いハッシュにする。 */
export function shareEventKey(
  content: ShareContent & { files?: { fileName?: string; size?: number | null; path?: string }[] | null },
): string {
  const source = JSON.stringify([
    content.text ?? "",
    content.webUrl ?? "",
    (content.files ?? []).map((file) => [file.fileName ?? file.path ?? "", file.size ?? 0]),
  ]);
  let a = 0x811c9dc5;
  let b = 0x1000193;
  for (let index = 0; index < source.length; index += 1) {
    const code = source.charCodeAt(index);
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = (Math.imul(b, 31) + code) >>> 0;
  }
  return `${source.length}-${a.toString(36)}-${b.toString(36)}`;
}
