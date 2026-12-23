/**
 * アプリを起動してから触れた画像の控え (docs/specs/choice-and-visit.md U7)。
 * 入力中のフォーム、復元の途中、登録の取り消しで戻す下書きの画像は、まだ・もうDBから
 * 参照されていないことがある。不要画像の整理では、控えにある画像を対象にしない。
 */
const touched = new Set<string>();

export function imageFileName(uri: string): string {
  return uri.split(/[?#]/)[0].split("/").pop() ?? "";
}

export function protectImage(uri: string | undefined): void {
  if (uri) touched.add(imageFileName(uri));
}

export function protectedImageNames(): ReadonlySet<string> {
  return touched;
}
