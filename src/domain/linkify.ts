import { isHttpUrl } from "./urlNormalize";

export interface TextPart {
  text: string;
  url?: string;
}

/** 末尾の句読点や、対になっていない閉じ括弧はURLに含めない。 */
function trimUrl(raw: string): string {
  let url = raw;
  for (;;) {
    const last = url.at(-1);
    if (last && ".,;:!?'\"".includes(last)) url = url.slice(0, -1);
    else if (last === ")" && url.split(")").length > url.split("(").length) url = url.slice(0, -1);
    else return url;
  }
}

/** メモの中の HTTP(S) だけをリンクとして分ける (QUICK02)。ほかの形式は文字のまま。 */
export function linkify(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let end = 0;
  // 日本語の文中では、全角文字の手前でURLが終わるとみなす。
  for (const match of text.matchAll(/https?:\/\/[\x21-\x7e]+/gi)) {
    const url = trimUrl(match[0].split(/[<>"`]/)[0]);
    if (!isHttpUrl(url)) continue;
    if (match.index > end) parts.push({ text: text.slice(end, match.index) });
    parts.push({ text: url, url });
    end = match.index + url.length;
  }
  if (end < text.length) parts.push({ text: text.slice(end) });
  return parts;
}
