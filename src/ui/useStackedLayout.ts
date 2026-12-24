import { useWindowDimensions } from "react-native";

/** 横並びをやめて縦に積む文字の倍率の目安 (docs/specs/follow-up/quality.md VIEW01)。 */
const LARGE_TEXT_SCALE = 1.3;
/** これより狭い画面では、標準の文字でも横並びが窮屈になる (VIEW09)。 */
const NARROW_WIDTH = 340;

/** 文字を大きくしているか画面が狭く、横並びを縦積みに変えるべきか。 */
export function useStackedLayout(): boolean {
  const { fontScale, width } = useWindowDimensions();
  return fontScale >= LARGE_TEXT_SCALE || width < NARROW_WIDTH;
}
