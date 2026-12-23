/** 短い辺の上限(px)。縦長のスクショ(幅 1080〜1440)は縮小せず、小さい文字の読みやすさを保つ。 */
export const MAX_SHORT_SIDE = 1440;

/** 縮小後の幅。縮小が要らなければ null。縦横比は保つ。 */
export function planImageWidth(width: number, height: number): number | null {
  const shortSide = Math.min(width, height);
  if (!(shortSide > MAX_SHORT_SIDE)) return null;
  return Math.round((width * MAX_SHORT_SIDE) / shortSide);
}
