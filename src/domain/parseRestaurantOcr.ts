import { isAddressLine, isPhoneLine } from "./sharedTextParse";

/**
 * 画像から読んだ行を店名・住所の候補に分ける純関数 (docs/specs/screenshot-ocr.md O2)。
 * 文字認識そのもの(services/ocr)と、候補を選ぶ画面からは切り離す。
 */

export interface OcrTextLine {
  text: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

export interface OcrCandidates {
  /** 有力な順の店名候補。 */
  names: string[];
  addresses: string[];
  /** 「読み取った文字から選ぶ」に出す全行(空行と重複を除く、上から順)。 */
  lines: string[];
  /** 未編集の空欄へ仮入力してよい店名。候補が競合するときは undefined。 */
  autoName?: string;
  autoAddress?: string;
}

const MAX_NAME_CANDIDATES = 5;
/** 1位の文字が2位よりこの倍率以上大きければ、見出し(店名)とみなして仮入力する。 */
const CLEAR_HEIGHT_RATIO = 1.35;

/** 操作ボタン・画面部品として単独で出てくる文字。 */
const UI_WORDS = new Set(
  [
    "フォロー", "フォロー中", "フォロワー", "フォローする", "いいね", "いいね!", "シェア", "保存", "保存済み", "保存する",
    "共有", "共有する", "コメント", "コメントする", "返信", "投稿", "投稿する", "検索", "ホーム", "戻る", "閉じる", "次へ", "もっと見る",
    "続きを読む", "メニュー", "写真", "動画", "リール", "ストーリーズ", "地図", "経路", "ルート", "ルート案内", "電話", "電話する",
    "ウェブサイト", "予約", "予約する", "ネット予約", "口コミ", "クチコミ", "概要", "最新", "設定", "編集", "完了", "キャンセル",
    "営業中", "営業時間外", "営業時間", "定休日", "まもなく閉店", "お気に入り", "行きたい", "行った", "送信", "メッセージ", "プロフィール",
    "広告", "pr", "follow", "following", "like", "likes", "share", "save", "saved", "reply", "send", "home", "search", "menu",
    "map", "call", "website", "directions", "reviews", "overview", "photos", "more", "back", "wifi", "wi-fi", "5g", "4g", "lte",
    "店名", "住所", "電話番号", "アクセス", "tel",
  ].map(normalizeWord),
);

const NOISE_PATTERNS: RegExp[] = [
  /^\d{1,2}[:：]\d{2}(\s*(am|pm))?$/i, // 時刻
  /^\d{1,3}\s*[%％]$/, // 電池残量
  /^[¥￥]?\s*[\d,]+\s*円?\s*([~〜～\-－]\s*[¥￥]?\s*[\d,]*\s*円?)?$/, // 価格・件数・数字だけ
  /^[~〜～]\s*[¥￥]?\s*[\d,]+\s*円?$/,
  /^[★☆⭐\s\d.,()（）]+$/, // 評価点・口コミ数
  /^\d+(\.\d+)?\s*[（(]?\s*[\d,]+\s*件?\s*[)）]?$/,
  /^[\d,.]+\s*(万|k|m)?\s*(件|人|回|票)?(の)?(いいね|フォロワー|口コミ|クチコミ|コメント|保存|投稿|レビュー|likes?|followers?|views?)[!！]?$/i,
  /(いいね|フォロワー|口コミ|クチコミ|コメント|レビュー)[!！]?\s*[:：]?\s*[\d,.]+/,
  /^(営業時間|営業|定休日|定休|休業日|ランチ|ディナー|l\.?o\.?|ラストオーダー)\s*[:：]?\s*[\d月火水木金土日無不祝年]/i,
  /\d{1,2}[:：]\d{2}\s*[~〜～\-－–—]\s*(翌)?\d{0,2}/, // 営業時間帯
  /^\d+\s*(秒|分|時間|日|週間|か月|ヶ月|年)前/, // 投稿の経過時間
  /^\d{4}[/年.-]\d{1,2}[/月.-]\d{1,2}/, // 日付
  /^\d+(\.\d+)?\s*(km|m|分)$/i, // 距離・所要時間
  /^[@#＠＃]\S+/, // アカウント名・ハッシュタグ
  /^[^\p{L}\p{N}]+$/u, // 記号だけ
];

export function parseRestaurantOcr(input: OcrTextLine[]): OcrCandidates {
  const seen = new Set<string>();
  const lines = input
    .map((line) => ({ ...line, text: tidyLine(line.text) }))
    .filter((line) => {
      if (!line.text || seen.has(line.text)) return false;
      seen.add(line.text);
      return true;
    });

  const addresses: string[] = [];
  const names: { text: string; score: number; height: number }[] = [];

  lines.forEach((line, index) => {
    if (isUrlLine(line.text) || isPhoneLine(stripLabel(line.text))) return;
    const withoutLabel = stripLabel(line.text);
    // 口コミの文中の地名を住所にしないよう、番地らしい数字がある短めの行だけを住所とする。
    if (isAddressLine(withoutLabel)) {
      if (/[\d０-９一二三四五六七八九十]/.test(withoutLabel) && withoutLabel.length <= 60) {
        addresses.push(withoutLabel.replace(/^〒?\s*\d{3}-?\d{4}\s*/, ""));
      }
      return;
    }
    if (isNoise(line.text)) return;
    names.push({
      text: line.text,
      height: line.height ?? 0,
      score: scoreName(line, index),
    });
  });

  const maxHeight = Math.max(0, ...names.map((name) => name.height));
  const ranked = names
    .map((name) => ({ ...name, score: name.score + (maxHeight > 0 ? (name.height / maxHeight) * 3 : 0) }))
    .sort((a, b) => b.score - a.score);

  const uniqueAddresses = [...new Set(addresses)];
  return {
    names: ranked.slice(0, MAX_NAME_CANDIDATES).map((name) => name.text),
    addresses: uniqueAddresses,
    lines: lines.map((line) => line.text),
    // 複数の店が写った画像で、店名と別の店の住所を組み合わせない。
    autoName: uniqueAddresses.length <= 1 ? clearWinner(ranked) : undefined,
    autoAddress: uniqueAddresses.length === 1 ? uniqueAddresses[0] : undefined,
  };
}

/** 迷いなく1つに決まる店名だけを返す。曖昧なら本人にチップで選んでもらう。 */
function clearWinner(
  ranked: { text: string; score: number; height: number }[],
): string | undefined {
  if (ranked.length === 0) return undefined;
  if (ranked.length === 1) return ranked[0].text;
  const [first, second] = ranked;
  const otherMaxHeight = Math.max(...ranked.slice(1).map((name) => name.height));
  const clearlyLarger =
    first.height > 0 && otherMaxHeight > 0 && first.height >= otherMaxHeight * CLEAR_HEIGHT_RATIO;
  return clearlyLarger && first.score > second.score ? first.text : undefined;
}

const SHOP_WORDS =
  /(食堂|酒場|酒店|居酒屋|焼鳥|焼き鳥|焼肉|焼き肉|鮨|寿司|すし|ラーメン|らーめん|拉麺|麺|そば|蕎麦|うどん|カフェ|cafe|café|coffee|珈琲|喫茶|bar|バル|ビストロ|bistro|トラットリア|レストラン|restaurant|キッチン|kitchen|ダイニング|dining|餃子|カレー|ベーカリー|bakery|パン|亭|屋|庵|軒|家|本店|支店|号店|店)/i;

function scoreName(line: OcrTextLine, index: number): number {
  const text = line.text;
  let score = Math.max(0, 1 - index * 0.05); // 上にあるほどわずかに有利
  if (SHOP_WORDS.test(text)) score += 2;
  if (text.length >= 2 && text.length <= 20) score += 1;
  if (text.length > 30) score -= 3; // 長い行は文章のことが多い
  if (/[。!！?？]/.test(text) || /(です|ます|した|ない|たい|よ|ね)$/.test(text)) score -= 2;
  if (text.length === 1) score -= 3;
  return score;
}

function isNoise(text: string): boolean {
  const normalized = text.normalize("NFKC").trim();
  return UI_WORDS.has(normalizeWord(normalized)) || NOISE_PATTERNS.some((pattern) => pattern.test(normalized));
}

function isUrlLine(text: string): boolean {
  return /^(https?:\/\/|www\.)/i.test(text) || /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(text);
}

function stripLabel(text: string): string {
  return text.replace(/^(住所|所在地|電話番号|電話|tel|℡|📍|📞)\s*[:：.]?\s*/iu, "").trim();
}

function tidyLine(text: string): string {
  const collapsed = text.replace(/[\s\u3000]+/g, " ").trim();
  // 日本語の文字間に入った余分な空白だけを詰め、店名の区切りの空白は「名 名」の形でも残す。
  const parts = collapsed.split(" ");
  const singles = parts.filter((part) => [...part].length === 1).length;
  return parts.length >= 3 && singles >= parts.length * 0.7 ? parts.join("") : collapsed;
}

function normalizeWord(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
}
