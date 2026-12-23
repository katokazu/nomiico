import type { OcrCandidates } from "./parseRestaurantOcr";

/**
 * 文字認識の結果をフォームへ入れるときの規則 (docs/specs/screenshot-ocr.md O3・O4)。
 * 本人の入力を上書きしないことをここだけで保証する。
 */
export type OcrField = "name" | "address";
export type OcrFieldValues = Record<OcrField, string>;

const FIELDS: OcrField[] = ["name", "address"];

/**
 * 候補が明確な欄だけを仮入力する。値がある欄と、本人が一度でも触った欄(消した欄を含む)は変えない。
 * filled には機械が入れた値を残し、画像を替えたときに外せるようにする。
 */
export function autoFillFromOcr(
  current: OcrFieldValues,
  touched: ReadonlySet<OcrField>,
  candidates: Pick<OcrCandidates, "autoName" | "autoAddress">,
): { values: Partial<OcrFieldValues>; filled: Partial<OcrFieldValues> } {
  const auto = { name: candidates.autoName, address: candidates.autoAddress };
  const values: Partial<OcrFieldValues> = {};
  for (const field of FIELDS) {
    const value = auto[field];
    if (value && !touched.has(field) && current[field].trim() === "") values[field] = value;
  }
  return { values, filled: { ...values } };
}

/** 画像を替えた・外したとき、機械が入れたままの値だけを空に戻す。本人が直した値は残す。 */
export function clearOcrFilled(
  current: OcrFieldValues,
  filled: Partial<OcrFieldValues>,
): Partial<OcrFieldValues> {
  const values: Partial<OcrFieldValues> = {};
  for (const field of FIELDS) {
    if (filled[field] !== undefined && current[field] === filled[field]) values[field] = "";
  }
  return values;
}
